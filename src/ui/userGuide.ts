import type { Language } from "../i18n";

/** Where the user guide is published: English at the root, every other language in its own folder. */
const GUIDE_URL = "https://itst.github.io/tafel/";

/** The user guide's start page in `language`. */
export const userGuideUrl = (language: Language): string => (language === "en" ? GUIDE_URL : `${GUIDE_URL}${language}/`);
