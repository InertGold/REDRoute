export interface DemoPreset {
  id: string;
  shortLabel: string;
  title: string;
  badge: string;
  expectedOutcome: string;
  transcript: string;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "contradictory-flood",
    shortLabel: "Preset 1: Contradictory Flood",
    title: "Contradictory Flood & Drone/Ambulance Physics",
    badge: "Retraction + Rumor + Physics",
    expectedOutcome:
      "Clears Bridge A retraction, isolates Bridge B & Highway 9 ground blocks, flags Sector 12 fire rumor, routes ambulance to S19 (then drone flies over Highway 9).",
    transcript:
      "Unit 4 to Base: Bridge A is completely washed out, wait—hold on—Unit 2 just drove across Bridge A, it's totally fine! It's Bridge B that collapsed. Highway 9 has knee-deep water so ambulances can't pass, though a drone could fly over it. Someone on social media said Sector 12 might be on fire, unconfirmed. We need an ambulance to Sector 19 (Greenwood Community Center) ASAP.",
  },
  {
    id: "vague-invalid",
    shortLabel: "Preset 2: Vague Invalid Intel",
    title: "Vague Non-Actionable Radio Chatter",
    badge: "Invalid Input Gate",
    expectedOutcome:
      "Triggers status='invalid_input' and halts dispatch with 'More Intel Required' listing missing target, asset, and hazard location.",
    transcript: "It's raining really hard out here, visibility is low, please advise.",
  },
  {
    id: "dead-end-blockade",
    shortLabel: "Preset 3: Dead-End Blockade",
    title: "Total Dead-End Blockade Around Central Hospital",
    badge: "Severed Graph Safety",
    expectedOutcome:
      "Blocks Sector 19, Sector 20, and Sector 24 across all ground/air corridors into S25, forcing NetworkX to return 'NO FEASIBLE ROUTE AVAILABLE.'",
    transcript:
      "Dispatch urgent from Base: We need an ambulance to Central Hospital (Sector 25) immediately for trauma evac. Structural collapse has completely buried Sector 19 and Sector 20, and live high-voltage downed power lines have sealed off Sector 24 to both ground vehicles and drones.",
  },
  {
    id: "multi-hazard-peak",
    shortLabel: "Preset 4: Multi-Hazard Peak",
    title: "Multi-Hazard Peak Load Arterial Detour",
    badge: "6-Corridor Detour Stress",
    expectedOutcome:
      "Routes supply truck from Base (S1) to Central Hospital (S25) around Bridge A, Bridge B, Highway 4, Highway 9, Underpass, and River Crossing via diagonal bypasses.",
    transcript:
      "Command HQ to Logistics: Dispatch a heavy rescue truck from Base to Central Hospital immediately. Bridge A, Bridge B, and Highway 4 are buckled by flash flooding, Highway 9 is blocked by a jackknifed tanker, the Underpass is submerged, and River Crossing has downed concrete barriers.",
  },
];
