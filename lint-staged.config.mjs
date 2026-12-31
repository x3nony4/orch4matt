export default {
  "*.{cjs,css,cts,html,js,json,jsonc,jsx,mjs,mts,scss,ts,tsx,yaml,yml}":
    "prettier --write",
  "*.{md,markdown}": ["prettier --write", "markdownlint-cli2 --fix"],
};
