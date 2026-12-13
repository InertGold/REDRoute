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
    title: "Contradictory Flood & Drone vs. Ambulance Physics",
    badge: "Retraction + Rumor + Physics",
    expectedOutcome:
      "Retracts MG Road washout, blocks Domlur Flyover, Silk Board Flyover & Outer Ring Road on ground, isolates Koramangala transformer fire rumor, routes ambulance from Majestic (B01) to HSR Layout (B27) while a drone flies directly over flooded links.",
    transcript:
      "Unit 4 to Majestic: MG Road is completely washed out, wait—hold on—Unit 2 just drove across MG Road, it's totally fine! It's Domlur Flyover that collapsed and blocked all ground traffic. Silk Board Flyover and Outer Ring Road have knee-deep flood water so ambulances cannot pass, though a drone could fly straight over them. Someone on social media claimed Koramangala has a transformer fire, completely unconfirmed. We need an ambulance from Majestic to HSR Layout ASAP.",
  },
  {
    id: "vague-invalid",
    shortLabel: "Preset 2: Vague Invalid Intel",
    title: "Vague Non-Actionable Radio Chatter",
    badge: "Invalid Input Gate",
    expectedOutcome:
      "Triggers status='invalid_input' and halts dispatch with 'More Intel Required' listing missing target, asset, and hazard location.",
    transcript:
      "Heavy rain near Indiranagar, visibility is really low, please advise.",
  },
  {
    id: "dead-end-blockade",
    shortLabel: "Preset 3: Dead-End Blockade",
    title: "Total Dead-End Blockade Around Bellandur (B28)",
    badge: "Severed Graph Safety",
    expectedOutcome:
      "Blocks all adjacent entry hubs into Bellandur / ORR (B28) — Manipal Hospital (B13), Koramangala Sony Signal (B14), and HSR Layout (B27) — forcing NetworkX to return 'NO FEASIBLE ROUTE AVAILABLE.'",
    transcript:
      "Dispatch urgent from Majestic: We need an ambulance to Bellandur (B28) immediately for trauma evac. Structural collapse and live high-voltage downed power lines have completely sealed off Manipal Hospital, Koramangala Sony Signal, and HSR Layout to both ground vehicles and drones.",
  },
  {
    id: "multi-hazard-peak",
    shortLabel: "Preset 4: Multi-Hazard Peak",
    title: "Multi-Hazard Peak Load Bengaluru Detour",
    badge: "6-Arterial Detour Stress",
    expectedOutcome:
      "Routes rescue truck from Majestic (B01) to Bellandur / ORR (B28) around 6 blocked arterials (MG Road, Residency Road, Domlur Flyover, Old Airport Road, Silk Board Flyover, and Outer Ring Road) via surviving northern/southern corridors.",
    transcript:
      "Command HQ at Majestic to Logistics: Dispatch a heavy rescue truck from Majestic to Bellandur immediately. MG Road, Residency Road, and Domlur Flyover are buckled by flash flooding, Old Airport Road is blocked by a jackknifed tanker, Silk Board Flyover is submerged, and Outer Ring Road has downed concrete barriers.",
  },
];
