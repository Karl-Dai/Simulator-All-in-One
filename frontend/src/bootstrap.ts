import { startNativeWindowTheme } from './nativeWindowTheme'
import { initGlassCapability } from '../../ui/glass/capability'
import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";

document.documentElement.dataset.simlab = "launcher";
initGlassCapability();

createApp(App).mount("#app");

void startNativeWindowTheme().catch(() => console.warn('Native window theme unavailable'))
