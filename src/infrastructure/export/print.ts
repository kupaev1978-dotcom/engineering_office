/**
 * Печать HTML-документа без всплывающих окон: страница пишется в скрытый iframe,
 * печать вызывается из него же, поэтому браузер не блокирует вывод на печать.
 */
export function printHtmlDocument(html: string): boolean {
  if (typeof document === 'undefined') return false;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.visibility = 'hidden';
  document.body.appendChild(frame);
  const doc = frame.contentDocument ?? frame.contentWindow?.document;
  if (!doc) {
    frame.remove();
    return false;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const runPrint = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      /* печать недоступна — останется окно с документом */
    }
  };
  // Даём браузеру разложить документ (шрифты и таблицы) перед печатью.
  window.setTimeout(runPrint, 350);
  window.setTimeout(() => frame.remove(), 60_000);
  return true;
}
