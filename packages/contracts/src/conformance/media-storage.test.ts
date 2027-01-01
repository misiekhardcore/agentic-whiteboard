import { createInMemoryMediaStorage } from "../testing";

import { describeMediaStorageContract } from "./media-storage";

describeMediaStorageContract("the in-memory media storage", () => ({
  storage: createInMemoryMediaStorage(),
}));
