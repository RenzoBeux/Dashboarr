// react-native-worklets 0.7+ throws on import when its native part isn't
// installed, which is always the case under Jest. Use its official mock.
jest.mock("react-native-worklets", () =>
  require("react-native-worklets/src/mock"),
);

// react-native-reanimated 4.7 registers its CSS event handler on import, and
// under Jest it runs the JS fallback module, which throws for that call (its
// own mock imports the same initializer). There is no native UI to send CSS
// events here, so make just that call a no-op. Jest loads the package's
// compiled `lib/module` build (error stacks show `src/` only through source
// maps); patch the class so every instance it creates gets the no-op.
const {
  createJSReanimatedModule,
} = require("react-native-reanimated/lib/module/ReanimatedModule/js-reanimated/JSReanimated");
Object.getPrototypeOf(createJSReanimatedModule()).setCSSEventHandler = () => {};
