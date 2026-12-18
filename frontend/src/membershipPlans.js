export const DEFAULT_MEMBERSHIP_PLANS = [
  {
    id: "basic",
    name: "BASIC",
    priceInRupees: 999,
    features: ["Gym Access", "Basic Equipment", "General Guidance", "Fitness Environment"],
    buttonLabel: "GET STARTED",
  },
  {
    id: "premium",
    name: "PREMIUM",
    priceInRupees: 1499,
    features: ["Full Gym Access", "Personal Guidance", "Workout Plan", "Priority Support"],
    buttonLabel: "JOIN PREMIUM",
    featured: true,
  },
  {
    id: "pro",
    name: "PRO",
    priceInRupees: 1999,
    features: ["Premium Gym Access", "Personal Trainer", "Customized Workout", "Fitness Consultation"],
    buttonLabel: "GO PRO",
  },
];
