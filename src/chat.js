// chat.js — чат общего мира: последние сообщения рядом с мини-картой и строка ввода. Enter открывает и отправляет, Esc закрывает.
// Сообщения пишут другие люди, поэтому на страницу они попадают только как текст, никогда как разметка
import { $ } from './core.js';
import { COLORS, el } from './board.js';
import { beep } from './audio.js';

const KEEP = 60, STAY = 15000;                               // сколько строк помним; мс, после которых строка тает, если чат закрыт
let G, talk = 0, said = 0;
export const chat = { open: false };

export function hear(id, name, text, mine) {
  const line = el('div'), who = el('b', '', name); who.style.color = COLORS[(id - 1) % 4]; line.append(who, el('span', '', text)); const box = $('c-lines'); box.prepend(line); while (box.children.length > KEEP) box.lastChild.remove();
  box.scrollTop = 0; setTimeout(() => line.classList.add('old'), STAY); if (!mine) { beep(880, 0.07, 0.1); setTimeout(() => beep(1175, 0.09, 0.1), 70); }
}
export function openChat() { if (chat.open) return; chat.open = true; $('chat').classList.add('open'); G.opened(); $('c-text').focus(); }
export function closeChat() { if (!chat.open) return; chat.open = false; $('chat').classList.remove('open'); $('c-lines').scrollTop = 0; $('c-text').blur(); }
export const clearChat = () => { closeChat(); $('c-lines').replaceChildren(); $('c-text').value = ''; };
// on — мы в общем мире, side — на экране меню или гараж: чат отодвигается от их колонки, а вместо клавиши появляется кнопка
export function placeChat(on, side) { $('chat').hidden = !on; $('chat').classList.toggle('side', side); if (!on) closeChat(); }

function submit() {
  const e = $('c-text'), text = e.value.trim(), t = performance.now(); if (!text) { closeChat(); return; }
  talk = Math.max(0, talk - (t - said) / 1200); said = t; if (talk > 4.5) { e.classList.add('wait'); setTimeout(() => e.classList.remove('wait'), 500); return; }      // тот же счёт ведёт хозяин мира: слишком частые он не пропустит
  talk++; G.say(text); e.value = ''; closeChat();
}
// game — что нужно от игры: say(text) отправляет, opened() вызывается, когда человек начал писать
export function buildChat(game) {
  G = game; const e = $('c-text'); $('c-write').addEventListener('click', openChat); e.addEventListener('blur', () => { if (document.hasFocus()) closeChat(); });
  e.addEventListener('keydown', k => { k.stopPropagation(); if (k.isComposing) return; if (k.key === 'Enter') { k.preventDefault(); submit(); } else if (k.key === 'Escape') { k.preventDefault(); closeChat(); } });      // дальше строки нажатия не идут: иначе буквы управляли бы машиной
}
