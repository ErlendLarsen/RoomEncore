import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import home from "@tabler/icons/outline/home.svg?raw";
import search from "@tabler/icons/outline/search.svg?raw";
import books from "@tabler/icons/outline/books.svg?raw";
import speaker from "@tabler/icons/outline/speakerphone.svg?raw";
import chevronDown from "@tabler/icons/outline/chevron-down.svg?raw";
import wifiOff from "@tabler/icons/outline/wifi-off.svg?raw";

const svgs = { home, search, books, speaker, chevronDown, wifiOff };
export type IconName = keyof typeof svgs;

/** Decorative Tabler icon; the control around it carries the accessible name. */
export const icon = (name: IconName) =>
  unsafeSVG(svgs[name].replace("<svg", '<svg aria-hidden="true" focusable="false"'));
