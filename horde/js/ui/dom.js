// Small DOM helpers shared by every UI module.
export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];
export const wait = ms => new Promise(r => setTimeout(r, ms));
