import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./theme.css";
import "./app-root";
import { registerSW } from "./register-sw";
registerSW(location, navigator);
