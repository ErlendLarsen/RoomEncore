import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import home from "@tabler/icons/outline/home.svg?raw";
import search from "@tabler/icons/outline/search.svg?raw";
import books from "@tabler/icons/outline/books.svg?raw";
import speaker from "@tabler/icons/outline/speakerphone.svg?raw";
import chevronLeft from "@tabler/icons/outline/chevron-left.svg?raw";
import chevronDown from "@tabler/icons/outline/chevron-down.svg?raw";
import play from "@tabler/icons/filled/player-play.svg?raw";
import pause from "@tabler/icons/filled/player-pause.svg?raw";
import prev from "@tabler/icons/outline/player-skip-back.svg?raw";
import next from "@tabler/icons/outline/player-skip-forward.svg?raw";
import shuffle from "@tabler/icons/outline/arrows-shuffle.svg?raw";
import repeat from "@tabler/icons/outline/repeat.svg?raw";
import repeatOne from "@tabler/icons/outline/repeat-once.svg?raw";
import volume from "@tabler/icons/outline/volume.svg?raw";
import volumeOff from "@tabler/icons/outline/volume-3.svg?raw";
import link from "@tabler/icons/outline/link.svg?raw";
import music from "@tabler/icons/outline/music.svg?raw";
import queue from "@tabler/icons/outline/playlist.svg?raw";
import more from "@tabler/icons/outline/dots.svg?raw";
import playNext from "@tabler/icons/outline/player-track-next.svg?raw";
import remove from "@tabler/icons/outline/trash.svg?raw";
import album from "@tabler/icons/outline/disc.svg?raw";
import plus from "@tabler/icons/outline/plus.svg?raw";
import chevronRight from "@tabler/icons/outline/chevron-right.svg?raw";
import arrowUp from "@tabler/icons/outline/arrow-up.svg?raw";
import arrowDown from "@tabler/icons/outline/arrow-down.svg?raw";
import grip from "@tabler/icons/outline/grip-vertical.svg?raw";
import edit from "@tabler/icons/outline/pencil.svg?raw";
import check from "@tabler/icons/outline/check.svg?raw";
import settings from "@tabler/icons/outline/settings.svg?raw";
import discover from "@tabler/icons/outline/compass.svg?raw";
import system from "@tabler/icons/outline/adjustments.svg?raw";
import moon from "@tabler/icons/outline/moon.svg?raw";
import sliders from "@tabler/icons/outline/adjustments-horizontal.svg?raw";
import crossfade from "@tabler/icons/outline/arrows-exchange.svg?raw";
import close from "@tabler/icons/outline/x.svg?raw";
import tv from "@tabler/icons/outline/device-tv.svg?raw";
import radio from "@tabler/icons/outline/radio.svg?raw";

const svgs = { close, home, search, books, speaker, chevronDown, chevronLeft, chevronRight, play, pause, prev, next, shuffle, repeat,
  repeatOne, volume, volumeOff, link, music, queue, more, playNext, remove, grip, album, plus, arrowUp, arrowDown, edit, check, settings, discover, system, moon, sliders, crossfade, tv, radio };
export type IconName = keyof typeof svgs;

/** Decorative Tabler icon; the control around it carries the accessible name. */
export const icon = (name: IconName) =>
  unsafeSVG(svgs[name].replace("<svg", '<svg aria-hidden="true" focusable="false"'));
