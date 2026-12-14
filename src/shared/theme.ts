export type Theme = "light" | "dark";
export const THEME_STORAGE_KEY = "pathly-theme";
export const THEME_COOKIE = "pathly-theme";

export const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement;try{
var s=localStorage.getItem("pathly-theme")||d.dataset.theme;
var t=s==="dark"||s==="system"&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
d.dataset.theme=t;d.style.colorScheme=t;
d.dataset.rail=localStorage.getItem("focuzzz-rail")==="1"?"yes":"no";
}catch(e){}})();`;
