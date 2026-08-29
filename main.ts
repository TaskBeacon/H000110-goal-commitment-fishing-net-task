import {
  StimBank,
  SubInfo,
  TaskSettings,
  TrialBuilder,
  mountTaskApp,
  next_trial_id,
  parsePsyflowConfig,
  reset_trial_counter,
  set_trial_context,
  type CompiledTrial,
  type TrialSnapshot
} from "psyflow-web";

import { FishingNetController, type FishingOutcome, type FishingTrialSpec } from "./src/controller";
import { runTrial, type TrialPlanAccess } from "./src/run_trial";
import type { SettingsView } from "./src/utils";

const TASK_ID = "H000110-goal-commitment-fishing-net-task";

async function loadConfig() {
  const response = await fetch(new URL("./config/config.yaml", import.meta.url));
  if (!response.ok) throw new Error(`Failed to load config: ${response.status} ${response.statusText}`);
  return parsePsyflowConfig(await response.text(), import.meta.url);
}

function signalUnit(trial: TrialBuilder, label: string, trigger: number | null) {
  const unit = trial.unit(label);
  set_trial_context(unit, {
    trial_id: trial.trial_id,
    phase: label,
    deadline_s: 0.001,
    valid_keys: [],
    block_id: trial.block_id,
    condition_id: trial.condition,
    task_factors: { stage: label },
    stim_id: null
  });
  unit.show({ duration: 0.001, onset_trigger: trigger });
}

function buildTrials(
  settings: SettingsView,
  stimBank: StimBank,
  controllerConfig: Record<string, unknown>
): CompiledTrial[] {
  reset_trial_counter();
  const total = Number(settings.total_trials);
  const triggers = settings.triggers as Record<string, number>;
  const controller = new FishingNetController(controllerConfig);
  const plans = new Map<number, FishingTrialSpec>();
  const outcomes = new Map<number, FishingOutcome>();

  return Array.from({ length: total }, (_, index) => {
    const plan = () => {
      const cached = plans.get(index);
      if (cached) return cached;
      const created = controller.nextTrial(index, total);
      plans.set(index, created);
      return created;
    };
    const outcome = (snapshot: TrialSnapshot) => {
      const cached = outcomes.get(index);
      if (cached) return cached;
      const raw = snapshot.units.choice?.response;
      const resolved = controller.applyChoice(plan(), typeof raw === "string" ? raw : null);
      outcomes.set(index, resolved);
      return resolved;
    };
    const access: TrialPlanAccess = { plan, outcome };
    const trial = new TrialBuilder({
      trial_id: next_trial_id(),
      block_id: "fishing_net_session",
      trial_index: index,
      condition: "decision_trial"
    });
    if (index === 0) {
      signalUnit(trial, "exp_onset", triggers.exp_onset);
      const instruction = trial.unit("instruction").addStim(
        stimBank.get("ocean_panel"),
        stimBank.get("instruction_text")
      );
      set_trial_context(instruction, {
        trial_id: trial.trial_id,
        phase: "instruction",
        deadline_s: null,
        valid_keys: [String(settings.continue_key)],
        block_id: trial.block_id,
        condition_id: trial.condition,
        task_factors: { stage: "instruction" },
        stim_id: "ocean_panel+instruction_text"
      });
      instruction.waitAndContinue({ keys: [String(settings.continue_key)] });
    }

    runTrial(trial, "decision_trial", { settings, stimBank, access });

    if (index === total - 1) {
      signalUnit(trial, "good_bye_onset", triggers.good_bye_onset);
      const goodbye = trial.unit("good_bye").addStim(
        stimBank.get("ocean_panel"),
        (snapshot) => stimBank.get_and_format("good_bye_text", {
          points: outcome(snapshot).points_after,
          trials: total
        })
      );
      set_trial_context(goodbye, {
        trial_id: trial.trial_id,
        phase: "good_bye",
        deadline_s: null,
        valid_keys: [String(settings.continue_key)],
        block_id: trial.block_id,
        condition_id: trial.condition,
        task_factors: { stage: "good_bye" },
        stim_id: "ocean_panel+good_bye_text"
      });
      goodbye.waitAndContinue({ keys: [String(settings.continue_key)] });
      signalUnit(trial, "exp_end", triggers.exp_end);
    }
    return trial.build();
  });
}

export async function main(root: HTMLElement) {
  const parsed = await loadConfig();
  const settings = TaskSettings.from_dict(parsed.task_config) as SettingsView;
  settings.triggers = parsed.trigger_config as Record<string, number>;
  const stimBank = new StimBank(parsed.stim_config);
  return mountTaskApp({
    root,
    task_id: TASK_ID,
    task_name: "Goal Commitment / Fishing-Net Task",
    task_description: "Browser companion for canonical T000110, preserving dynamic seafood offers, commitment, abandonment, and one-point net completion.",
    settings,
    subInfo: new SubInfo(parsed.subform_config),
    stimBank,
    buildTrials: () => buildTrials(settings, stimBank, parsed.controller_config)
  });
}

export default main;

