import { useEffect, useState, type MouseEvent } from "react";

export const pages = {
  chords: { href: "/", label: "Chord Suggestions" },
  practice: { href: "#practice", label: "Practice" },
  profile: { href: "#profile", label: "Profile" },
};

export type Page = keyof typeof pages;
export const pageIds: Page[] = ["profile", "practice", "chords"];

function currentPage(): Page {
  const { hash } = window.location;
  return pageIds.find((page) => pages[page].href === hash) ?? "chords";
}

export function followPage(event: MouseEvent<HTMLAnchorElement>, action: () => void): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  action();
}

export function useNavigation() {
  const [page, setPage] = useState(currentPage);

  useEffect(() => {
    const sync = () => setPage(currentPage());
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);

  function navigate(next: Page): void {
    if (next === currentPage()) return;
    window.history.pushState(null, "", pages[next].href);
    setPage(next);
  }

  return { page, navigate };
}
