import { PythonRandom } from "psyflow-web";

export const GOODS = ["crab", "octopus", "fish"] as const;
export const POSITION_KEYS = ["1", "2", "3"] as const;
export type Good = (typeof GOODS)[number];

export interface FishingTrialSpec {
  session_trial: number;
  goal_index: number;
  goal_trial: number;
  goal_started: boolean;
  net_size: number;
  accumulated: number;
  current_good: Good | null;
  offers: Record<Good, number>;
  display_order: [Good, Good, Good];
  points: number;
  trials_remaining: number;
  condition: "decision_trial";
}

export interface FishingOutcome {
  choice_type: "initial" | "persistence" | "abandonment" | "timeout";
  chosen_good: Good | null;
  selected_offer: number | null;
  previous_good: Good | null;
  previous_accumulated: number;
  abandoned_quantity: number;
  accumulated_after: number;
  goal_progress_before: number;
  goal_progress_after: number;
  goal_completed: boolean;
  points_after: number;
}

export type ControllerConfig = Record<string, unknown>;

export class FishingNetController {
  private readonly rng: PythonRandom;
  private gaussianSpare: number | null = null;
  private readonly config: {
    netSizeMin: number; netSizeMax: number; initialMean: number; initialSd: number;
    walkSd: number; jumpUp: number; jumpDown: number; jumpMin: number; jumpMax: number;
    feasibleMin: number; feasibleMax: number;
  };
  private goalIndex = 0;
  private goalTrial = 0;
  private netSize = 0;
  private accumulated = 0;
  private currentGood: Good | null = null;
  private offers: Record<Good, number> = { crab: 0, octopus: 0, fish: 0 };
  private anchors: Record<Good, number> = { crab: 0, octopus: 0, fish: 0 };
  private points = 0;
  private needsNewGoal = true;
  private pendingTrial: number | null = null;

  constructor(raw: ControllerConfig = {}) {
    this.rng = new PythonRandom(Number(raw.seed ?? 110110));
    this.config = {
      netSizeMin: Number(raw.net_size_min ?? 12),
      netSizeMax: Number(raw.net_size_max ?? 72),
      initialMean: Number(raw.initial_offer_mean ?? 6),
      initialSd: Number(raw.initial_offer_sd ?? 1),
      walkSd: Number(raw.walk_sd ?? Math.sqrt(0.8)),
      jumpUp: Number(raw.jump_up_probability ?? 0.1),
      jumpDown: Number(raw.jump_down_probability ?? 0.1),
      jumpMin: Number(raw.jump_min ?? 3),
      jumpMax: Number(raw.jump_max ?? 9),
      feasibleMin: Number(raw.feasible_min_trials ?? 4),
      feasibleMax: Number(raw.feasible_max_trials ?? 14)
    };
  }

  private uniform(minimum: number, maximum: number): number {
    return minimum + this.rng.random() * (maximum - minimum);
  }

  private gaussian(mean: number, sd: number): number {
    if (this.gaussianSpare !== null) {
      const value = this.gaussianSpare;
      this.gaussianSpare = null;
      return mean + sd * value;
    }
    const angle = this.rng.random() * Math.PI * 2;
    const radius = Math.sqrt(-2 * Math.log(1 - this.rng.random()));
    this.gaussianSpare = Math.sin(angle) * radius;
    return mean + sd * Math.cos(angle) * radius;
  }

  private sampleGoal(): { netSize: number; offers: Record<Good, number> } {
    let fallbackSize = this.config.netSizeMin;
    let fallbackOffers: Record<Good, number> = { crab: 6, octopus: 6, fish: 6 };
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const netSize = this.rng.randint(this.config.netSizeMin, this.config.netSizeMax);
      const offers = Object.fromEntries(
        GOODS.map((good) => [good, this.gaussian(this.config.initialMean, this.config.initialSd)])
      ) as Record<Good, number>;
      const steps = Math.ceil(netSize / Math.max(0.1, ...Object.values(offers)));
      fallbackSize = netSize;
      fallbackOffers = offers;
      if (steps >= this.config.feasibleMin && steps <= this.config.feasibleMax) {
        return { netSize, offers };
      }
    }
    return { netSize: fallbackSize, offers: fallbackOffers };
  }

  private startGoal(): void {
    const sampled = this.sampleGoal();
    this.goalIndex += 1;
    this.goalTrial = 0;
    this.netSize = sampled.netSize;
    this.accumulated = 0;
    this.currentGood = null;
    this.offers = { ...sampled.offers };
    this.anchors = { ...sampled.offers };
    this.needsNewGoal = false;
  }

  private evolveOffers(): void {
    for (const good of GOODS) {
      const draw = this.rng.random();
      if (draw < this.config.jumpUp) {
        this.anchors[good] += this.uniform(this.config.jumpMin, this.config.jumpMax);
        this.offers[good] = this.anchors[good];
      } else if (draw < this.config.jumpUp + this.config.jumpDown) {
        this.anchors[good] -= this.uniform(this.config.jumpMin, this.config.jumpMax);
        this.offers[good] = this.anchors[good];
      } else {
        this.offers[good] += this.gaussian(0, this.config.walkSd);
      }
    }
  }

  nextTrial(sessionTrial: number, totalTrials: number): FishingTrialSpec {
    if (this.pendingTrial !== null) throw new Error("Previous FishingTrialSpec is unresolved");
    const goalStarted = this.needsNewGoal;
    if (goalStarted) this.startGoal(); else this.evolveOffers();
    const order = this.rng.shuffle([...GOODS]) as [Good, Good, Good];
    this.pendingTrial = sessionTrial;
    return {
      session_trial: sessionTrial,
      goal_index: this.goalIndex,
      goal_trial: this.goalTrial,
      goal_started: goalStarted,
      net_size: this.netSize,
      accumulated: this.accumulated,
      current_good: this.currentGood,
      offers: { ...this.offers },
      display_order: order,
      points: this.points,
      trials_remaining: Math.max(0, totalTrials - sessionTrial),
      condition: "decision_trial"
    };
  }

  applyChoice(plan: FishingTrialSpec, responseKey: string | null): FishingOutcome {
    if (this.pendingTrial !== plan.session_trial) throw new Error("Trial plan does not match controller state");
    const previousGood = this.currentGood;
    const previousAccumulated = this.accumulated;
    let chosenGood: Good | null = null;
    let selectedOffer: number | null = null;
    let abandonedQuantity = 0;
    let choiceType: FishingOutcome["choice_type"] = "timeout";
    const keyIndex = POSITION_KEYS.indexOf(responseKey as (typeof POSITION_KEYS)[number]);
    if (keyIndex >= 0) {
      chosenGood = plan.display_order[keyIndex];
      selectedOffer = plan.offers[chosenGood];
      if (previousGood === null) {
        choiceType = "initial";
        this.accumulated = Math.max(0, selectedOffer);
      } else if (chosenGood === previousGood) {
        choiceType = "persistence";
        this.accumulated = Math.max(0, previousAccumulated + selectedOffer);
      } else {
        choiceType = "abandonment";
        abandonedQuantity = previousAccumulated;
        this.accumulated = Math.max(0, selectedOffer);
      }
      this.currentGood = chosenGood;
    }
    this.goalTrial += 1;
    const completed = chosenGood !== null && this.accumulated >= this.netSize;
    if (completed) {
      this.points += 1;
      this.needsNewGoal = true;
    }
    this.pendingTrial = null;
    return {
      choice_type: choiceType,
      chosen_good: chosenGood,
      selected_offer: selectedOffer,
      previous_good: previousGood,
      previous_accumulated: previousAccumulated,
      abandoned_quantity: abandonedQuantity,
      accumulated_after: this.accumulated,
      goal_progress_before: this.netSize ? previousAccumulated / this.netSize : 0,
      goal_progress_after: this.netSize ? Math.min(1, this.accumulated / this.netSize) : 0,
      goal_completed: completed,
      points_after: this.points
    };
  }
}

