import {
  set_trial_context,
  type StimBank,
  type StimSpec,
  type StimUnit,
  type TrialBuilder,
  type TrialSnapshot
} from "psyflow-web";

import {
  POSITION_KEYS,
  type FishingOutcome,
  type FishingTrialSpec
} from "./controller";
import { goalIntroStimuli, offerStimuli, type SettingsView } from "./utils";

export interface TrialPlanAccess {
  plan: () => FishingTrialSpec;
  outcome: (snapshot: TrialSnapshot) => FishingOutcome;
}

function addDynamicStimuli(
  unit: StimUnit,
  builder: (snapshot: TrialSnapshot) => StimSpec[],
  maximum = 18
): StimUnit {
  for (let index = 0; index < maximum; index += 1) {
    unit.addStim((snapshot) => builder(snapshot)[index] ?? null);
  }
  return unit;
}

function taskFactors(access: TrialPlanAccess, stage: string): Record<string, unknown> {
  return {
    session_trial: () => access.plan().session_trial,
    goal_index: () => access.plan().goal_index,
    goal_trial: () => access.plan().goal_trial,
    goal_started: () => access.plan().goal_started,
    net_size: () => access.plan().net_size,
    accumulated: () => access.plan().accumulated,
    current_good: () => access.plan().current_good,
    offers: () => ({ ...access.plan().offers }),
    display_order: () => [...access.plan().display_order],
    points: () => access.plan().points,
    trials_remaining: () => access.plan().trials_remaining,
    stage
  };
}

export function runTrial(
  trial: TrialBuilder,
  condition: "decision_trial",
  options: {
    settings: SettingsView;
    stimBank: StimBank;
    access: TrialPlanAccess;
  }
) {
  const { settings, stimBank, access } = options;
  const triggers = settings.triggers as Record<string, number>;
  const staticBlockId = String(trial.block_id ?? "fishing_net_session");

  const blockOnset = trial.unit("block_onset").when(() => access.plan().goal_started);
  set_trial_context(blockOnset, {
    trial_id: trial.trial_id,
    phase: "block_onset",
    deadline_s: 0.001,
    valid_keys: [],
    block_id: staticBlockId,
    condition_id: condition,
    task_factors: taskFactors(access, "block_onset"),
    stim_id: null
  });
  blockOnset.show({ duration: 0.001, onset_trigger: triggers.block_onset });

  const intro = addDynamicStimuli(
    trial.unit("goal_intro").when(() => access.plan().goal_started),
    () => goalIntroStimuli(stimBank, settings, access.plan()),
    6
  );
  set_trial_context(intro, {
    trial_id: trial.trial_id,
    phase: "goal_intro",
    deadline_s: null,
    valid_keys: [String(settings.continue_key)],
    block_id: staticBlockId,
    condition_id: condition,
    task_factors: taskFactors(access, "goal_intro"),
    stim_id: "ocean_panel+goal_intro_text+net_track+status_text"
  });
  intro.waitAndContinue({
    keys: [String(settings.continue_key)],
    onset_trigger: triggers.goal_intro_onset
  }).to_dict();

  const preview = addDynamicStimuli(
    trial.unit("offer_preview"),
    () => offerStimuli(stimBank, settings, access.plan(), false)
  );
  set_trial_context(preview, {
    trial_id: trial.trial_id,
    phase: "offer_preview",
    deadline_s: Number(settings.offer_preview_s),
    valid_keys: [],
    block_id: staticBlockId,
    condition_id: condition,
    task_factors: taskFactors(access, "offer_preview"),
    stim_id: "seafood_offers+current_net+status_text"
  });
  preview.show({
    duration: Number(settings.offer_preview_s),
    onset_trigger: triggers.offer_preview_onset
  }).to_dict();

  const choice = addDynamicStimuli(
    trial.unit("choice"),
    () => offerStimuli(stimBank, settings, access.plan(), true)
  );
  set_trial_context(choice, {
    trial_id: trial.trial_id,
    phase: "choice",
    deadline_s: Number(settings.choice_window_s),
    valid_keys: [...POSITION_KEYS],
    block_id: staticBlockId,
    condition_id: condition,
    task_factors: taskFactors(access, "choice"),
    stim_id: "seafood_offers+current_net+choice_prompt+status_text"
  });
  choice.captureResponse({
    keys: [...POSITION_KEYS],
    duration: Number(settings.choice_window_s),
    onset_trigger: triggers.choice_onset,
    response_trigger: {
      "1": triggers.choice_top,
      "2": triggers.choice_middle,
      "3": triggers.choice_bottom
    },
    timeout_trigger: triggers.choice_timeout,
    terminate_on_response: true
  }).to_dict();

  const update = addDynamicStimuli(
    trial.unit("net_update"),
    (snapshot) => offerStimuli(
      stimBank,
      settings,
      access.plan(),
      false,
      access.outcome(snapshot)
    )
  );
  const updateFactors = taskFactors(access, "net_update");
  Object.assign(updateFactors, {
    choice_type: (snapshot: TrialSnapshot) => access.outcome(snapshot).choice_type,
    chosen_good: (snapshot: TrialSnapshot) => access.outcome(snapshot).chosen_good,
    selected_offer: (snapshot: TrialSnapshot) => access.outcome(snapshot).selected_offer,
    abandoned_quantity: (snapshot: TrialSnapshot) => access.outcome(snapshot).abandoned_quantity,
    accumulated_after: (snapshot: TrialSnapshot) => access.outcome(snapshot).accumulated_after,
    goal_completed: (snapshot: TrialSnapshot) => access.outcome(snapshot).goal_completed,
    points_after: (snapshot: TrialSnapshot) => access.outcome(snapshot).points_after
  });
  set_trial_context(update, {
    trial_id: trial.trial_id,
    phase: "net_update",
    deadline_s: Number(settings.net_update_s),
    valid_keys: [],
    block_id: staticBlockId,
    condition_id: condition,
    task_factors: updateFactors,
    stim_id: "seafood_offers+updated_net+status_text"
  });
  update.show({
    duration: Number(settings.net_update_s),
    onset_trigger: (snapshot) => access.outcome(snapshot).goal_completed
      ? triggers.goal_complete_onset
      : triggers.net_update_onset
  }).to_dict();

  const blockEnd = trial.unit("block_end").when((snapshot) => access.outcome(snapshot).goal_completed);
  set_trial_context(blockEnd, {
    trial_id: trial.trial_id,
    phase: "block_end",
    deadline_s: 0.001,
    valid_keys: [],
    block_id: staticBlockId,
    condition_id: condition,
    task_factors: taskFactors(access, "block_end"),
    stim_id: null
  });
  blockEnd.show({ duration: 0.001, onset_trigger: triggers.block_end });

  trial.finalize((snapshot, _runtime, helpers) => {
    const plan = access.plan();
    const outcome = access.outcome(snapshot);
    const response = snapshot.units.choice?.response;
    const responseKey = typeof response === "string" ? response : "";
    const rt = snapshot.units.choice?.rt;
    const row = {
      block_id: `net_${String(plan.goal_index).padStart(3, "0")}`,
      block_idx: plan.goal_index - 1,
      condition_id: `net_${String(plan.goal_index).padStart(3, "0")}_trial_${String(plan.goal_trial).padStart(2, "0")}`,
      ...plan,
      display_order: [...plan.display_order],
      offers: { ...plan.offers },
      response_key: responseKey,
      response_rt: typeof rt === "number" ? rt : null,
      timed_out: responseKey.length === 0,
      ...outcome
    };
    Object.entries(row).forEach(([key, value]) => helpers.setTrialState(key, value));
  });
  return trial;
}

export { runTrial as run_trial };
export default runTrial;
