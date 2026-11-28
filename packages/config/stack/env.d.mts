export type StackSecrets = {
  jwtSecret: string;
  anonymousKey: string;
  serviceRoleKey: string;
  realtimeEncKey: string;
  secretKeyBase: string;
  metaCryptoKey: string;
  s3AccessKeyId: string;
  s3AccessKeySecret: string;
  dashboardPassword: string;
};

export type StackEnvironmentOptions = {
  database: string;
  password: string;
  exposedPort: string;
  gatewayPort: string;
  secrets: StackSecrets;
};

export type EnvironmentEntry = [name: string, value: string];

export declare function mergeEnvironmentText(text: string, entries: EnvironmentEntry[]): string;

export declare function legacyApiKey(role: string, jwtSecret: string): string;

export declare function stackSecrets(): StackSecrets;

export declare function stackEnvironment(options: StackEnvironmentOptions): EnvironmentEntry[];

export declare function appEnvironment(stack: Record<string, string>): EnvironmentEntry[];

export declare const STACK_POSTGRES_PORT: string;
export declare const STACK_GATEWAY_PORT: string;
export declare const STACK_DATABASE: string;
