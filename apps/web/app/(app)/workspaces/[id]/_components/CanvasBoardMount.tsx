"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";

import type { CanvasBoard as CanvasBoardComponent } from "./CanvasBoard";

const CanvasBoardClient = dynamic(
  () => import("./CanvasBoard").then((module) => module.CanvasBoard),
  { ssr: false },
);

export function CanvasBoard(props: ComponentProps<typeof CanvasBoardComponent>) {
  return <CanvasBoardClient {...props} />;
}
