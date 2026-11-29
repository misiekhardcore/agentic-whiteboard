/** Inside-the-workspace section copy. */
export const surfaces = {
  id: "surfaces",
  eyebrow: "Inside the workspace",
  title: "One agent, one workspace, your whole team",
  lead: "Every surface shares one agent and one context. Draw the flow, write the spec, accept the edit — nothing gets copied between tabs.",
  items: [
    {
      id: "canvas",
      title: "Canvas",
      description:
        "An infinite whiteboard where the agent draws flowcharts, ERDs, architecture diagrams and org charts shape by shape, and edits them in place on your request.",
      bullets: [
        "Prompt a flowchart, ERD, architecture diagram or org chart",
        "Select a shape and ask for a change — edited in place, never redrawn",
        "Labels, spacing and connectors stay intact as the diagram grows",
      ],
    },
    {
      id: "docs",
      title: "Docs",
      description:
        "A block editor where the agent turns a diagram into a written spec, and rewrites or summarizes sections on command.",
      bullets: [
        "Turn the canvas diagram into a structured first draft",
        "Rewrite, shorten or summarize a section without leaving the page",
        "Every block stays editable — the agent writes, you decide",
      ],
    },
    {
      id: "agent",
      title: "Agent edits",
      description:
        "An agent change arrives as a proposal, not a surprise: the document shows the before and after, and nothing lands until someone with the same rights approves it.",
      bullets: [
        "Read each proposed block as a diff before it commits",
        "Approve or reject in place; the document is untouched until you do",
        "Every accepted change stays attributed to the agent that made it",
      ],
    },
  ],
} as const;

export type LandingFeature = (typeof surfaces)["items"][number];
export type SurfaceId = LandingFeature["id"];
