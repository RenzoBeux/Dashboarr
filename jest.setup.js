// react-native-worklets 0.7+ throws on import when its native part isn't
// installed, which is always the case under Jest. Use its official mock.
jest.mock("react-native-worklets", () =>
  require("react-native-worklets/src/mock"),
);
