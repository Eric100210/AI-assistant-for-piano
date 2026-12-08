import { followPage, pageIds, pages, type Page } from "../navigation";
import { LogoMark } from "./Icons";
import styles from "./AppHeader.module.css";

export function AppHeader({ page, onNavigate }: { page: Page; onNavigate: (page: Page) => void }): JSX.Element {
  return (
    <header className={styles.sidebar}>
      <a className={styles.brand} href="/" aria-label="MusAIc home" onClick={(event) => {
        followPage(event, () => onNavigate("chords"));
      }}>
        <span className={styles.logo}>
          <LogoMark width={22} height={22} />
        </span>
        <span className={styles.wordmark}>MusAIc</span>
      </a>

      <nav aria-label="Main navigation">
        <ul className={styles.links}>
          {pageIds.map((item) => (
            <li key={item}>
              <a href={pages[item].href} aria-current={page === item ? "page" : undefined} onClick={(event) => {
                followPage(event, () => onNavigate(item));
              }}>{pages[item].label}</a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
