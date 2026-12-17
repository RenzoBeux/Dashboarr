import type { ReactElement } from "react";

export interface TestRoot {
  update: (element: ReactElement) => void;
  unmount: () => void;
}

// A devDependency without type declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const { create } = require("react-test-renderer") as {
  create: (element: ReactElement) => TestRoot;
};
