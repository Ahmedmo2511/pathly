export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "pathly-theme";
export const THEME_COOKIE = "pathly-theme";

export const THEME_INIT_SCRIPT = `(function(){try{var k="pathly-theme",s=localStorage.getItem(k),d=document.documentElement,t=s==="dark"||s==="light"?s:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");d.dataset.theme=t;d.style.colorScheme=t;}catch(e){}})();`;
