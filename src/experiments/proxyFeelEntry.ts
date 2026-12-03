import { startProxyFeel } from "./proxyFeelPage";

const scene = document.getElementById("scene");
const readout = document.getElementById("readout");

if (!scene || !readout) throw new Error("Missing #scene or #readout");

startProxyFeel(scene, readout);
