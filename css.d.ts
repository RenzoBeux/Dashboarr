// TypeScript 6 checks side-effect imports; app/_layout.tsx imports the
// NativeWind stylesheet (global.css), which Metro compiles.
declare module "*.css";
