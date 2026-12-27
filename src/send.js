// Shared by the window and the tests.
// shortcut: recognises prompts by their wording; step 2 replaces this with agents reporting their own state.
// Only what a prompt draws: a selected numbered choice, y/n, or an "enter to confirm" footer. An agent asking
// "what do you want to do?" in a reply is not one.
const ASKING = /^\s*[❯›>]\s*\d+\.\s|\(y\/n\)|\[y\/n\]|enter (to )?(confirm|continue|select)/im;

// True when the screen shows a question, where our Enter would pick an answer for the user.
const isAsking = screen => ASKING.test(screen);

// Bracketed paste keeps a multi-line message as one message. Enter is sent separately.
const paste = text => `\x1b[200~${text.replace(/\x1b/g, '')}\x1b[201~`;

// A real input box shows what was pasted; a menu does not. Enter is pressed only after this is true,
// so a question worded in a way ASKING does not know still cannot be answered by us.
function echoed(before, after, text) {
  const squash = s => s.replace(/[\s│┃|]/g, '');
  const mark = squash(text.trim().split('\n')[0]).slice(0, 16);
  const count = (s, part) => squash(s).split(part).length - 1;
  return [mark, '[Pasted'].some(part => count(after, part) > count(before, part));
}

if (typeof module !== 'undefined') module.exports = { isAsking, paste, echoed };
