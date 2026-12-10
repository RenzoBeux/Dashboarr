import {
  ArrowDown01,
  ArrowDown10,
  ArrowDownNarrowWide,
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowDownZA,
  CalendarArrowDown,
  CalendarArrowUp,
  CalendarClock,
  CalendarMinus,
  CalendarPlus,
  ClockArrowDown,
  ClockArrowUp,
  SlidersHorizontal,
} from "lucide-react-native";
import type { MoviesSortKey } from "@/store/sort-store";

/**
 * The icon the library search field's filter-and-sort button draws for the
 * current sort, so the sort shows without a chip (the #483 review dropped the
 * sort chip: it hides nothing and is remembered between launches). Movies'
 * keys cover the series keys too.
 */
const SORT_ICONS: Record<MoviesSortKey, React.ComponentType<any>> = {
  "added-desc": CalendarPlus,
  "added-asc": CalendarMinus,
  "next-airing-asc": CalendarClock,
  "title-asc": ArrowDownAZ,
  "title-desc": ArrowDownZA,
  "year-desc": ArrowDown10,
  "year-asc": ArrowDown01,
  "release-desc": CalendarArrowDown,
  "release-asc": CalendarArrowUp,
  "size-desc": ArrowDownWideNarrow,
  "size-asc": ArrowDownNarrowWide,
  "duration-desc": ClockArrowDown,
  "duration-asc": ClockArrowUp,
};

export function librarySortIcon(sort: MoviesSortKey): React.ComponentType<any> {
  return SORT_ICONS[sort] ?? SlidersHorizontal;
}
