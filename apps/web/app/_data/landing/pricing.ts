/**
 * Pricing section copy. Which plans each tab shows and every number on a card
 * come from the billing catalog in `@v2/capabilities`; nothing in this module
 * is a price.
 */
export const pricing = {
  id: "pricing",
  eyebrow: "Pricing",
  title: "Plans that grow the way your board does",
  lead: "Start free on your own canvas. Move up when you need more credits, public share links, or a whole team around the board — every plan includes the same agent, canvas, docs and board.",
  tabs: {
    personal: "Personal",
    team: "Team",
  },
  featuredId: "pro",
  note: "Monthly billing in USD. Change or cancel your plan any time from the billing portal.",
} as const;
