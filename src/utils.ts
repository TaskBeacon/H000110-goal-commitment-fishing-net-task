import type { StimBank, StimSpec, TaskSettings } from "psyflow-web";
import { GOODS, type FishingOutcome, type FishingTrialSpec, type Good } from "./controller";

export type SettingsView = TaskSettings & Record<string, unknown>;

function rebuild(stimBank: StimBank, key: string, overrides: Record<string, unknown> = {}): StimSpec {
  return { ...stimBank.resolve(key), ...structuredClone(overrides) } as StimSpec;
}

function goodIcon(stimBank: StimBank, good: Good, pos: [number, number], size: [number, number]): StimSpec {
  return rebuild(stimBank, `${good}_icon`, { pos, size });
}

export function goalIntroStimuli(
  stimBank: StimBank,
  settings: SettingsView,
  plan: FishingTrialSpec
): StimSpec[] {
  return [
    stimBank.resolve("ocean_panel"),
    stimBank.resolve("goal_intro_text"),
    stimBank.resolve("net_label"),
    rebuild(stimBank, "net_track", {
      pos: [Number(settings.net_left_x) + Number(settings.net_width) / 2, Number(settings.net_y)],
      width: Number(settings.net_width)
    }),
    stimBank.get_and_format("status_text", {
      points: plan.points,
      remaining: plan.trials_remaining,
      total: Number(settings.total_trials)
    })
  ];
}

export function offerStimuli(
  stimBank: StimBank,
  settings: SettingsView,
  plan: FishingTrialSpec,
  showQuestion: boolean,
  outcome: FishingOutcome | null = null
): StimSpec[] {
  const rowY = (settings.option_row_y as number[]).map(Number);
  const zeroX = Number(settings.offer_zero_x);
  const pixelsPerUnit = Number(settings.offer_pixels_per_unit);
  const maxWidth = Number(settings.offer_max_width);
  const netLeft = Number(settings.net_left_x);
  const netWidth = Number(settings.net_width);
  const netY = Number(settings.net_y);
  const shownAccumulated = outcome?.accumulated_after ?? plan.accumulated;
  const shownGood = outcome?.chosen_good ?? plan.current_good;
  const shownPoints = outcome?.points_after ?? plan.points;
  const stimuli: StimSpec[] = [
    stimBank.resolve("ocean_panel"),
    stimBank.get_and_format("status_text", {
      points: shownPoints,
      remaining: plan.trials_remaining,
      total: Number(settings.total_trials)
    }),
    stimBank.resolve("net_label"),
    rebuild(stimBank, "net_track", { pos: [netLeft + netWidth / 2, netY], width: netWidth })
  ];
  plan.display_order.forEach((good, position) => {
    const y = rowY[position];
    stimuli.push(goodIcon(stimBank, good, [Number(settings.creature_x), y], [64, 64]));
    stimuli.push(rebuild(stimBank, "offer_track", { pos: [zeroX + maxWidth / 2, y], width: maxWidth }));
    const offer = plan.offers[good];
    const width = Math.min(maxWidth, Math.max(2, Math.abs(offer) * pixelsPerUnit));
    const direction = offer >= 0 ? 1 : -1;
    stimuli.push(rebuild(stimBank, offer >= 0 ? "offer_positive_bar" : "offer_negative_bar", {
      pos: [zeroX + direction * width / 2, y], width
    }));
  });
  const fillRatio = plan.net_size ? Math.min(1, Math.max(0, shownAccumulated / plan.net_size)) : 0;
  if (fillRatio > 0) {
    const width = Math.max(2, netWidth * fillRatio);
    stimuli.push(rebuild(stimBank, "net_fill", { pos: [netLeft + width / 2, netY], width }));
  }
  if (shownGood && GOODS.includes(shownGood)) {
    stimuli.push(goodIcon(stimBank, shownGood, [Number(settings.net_icon_x), netY], [58, 58]));
  } else {
    stimuli.push(stimBank.resolve("net_empty_text"));
  }
  if (showQuestion) stimuli.push(stimBank.resolve("choice_prompt"));
  if (outcome?.goal_completed) {
    stimuli.push(stimBank.get_and_format("complete_text", { points: shownPoints }));
  }
  return stimuli;
}

export function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

