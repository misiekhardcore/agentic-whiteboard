export type TextFile = { path: string; text: string };

export declare const SERVER_ONLY_VARIABLES: string[];

export declare function isClientModule(text: string): boolean;

export declare function findServerKeyLeaks(input: {
  modules?: TextFile[];
  bundles?: TextFile[];
  secrets?: string[];
}): string[];
