import { enterFakeHome } from "./fake-home";

export const fakeHome = enterFakeHome(process.argv[1] ?? "");
