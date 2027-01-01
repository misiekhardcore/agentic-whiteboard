"use client";

import dynamic from "next/dynamic";

export const CanvasBoard = dynamic(
  () => import("./CanvasBoard").then((module) => module.CanvasBoard),
  { ssr: false },
);
