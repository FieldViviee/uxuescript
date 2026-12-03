import { config } from "@injected/chaoxing/runtime.js";
import { confirm } from "@injected/utils/backend.js";
import { SELECTORS } from "@injected/chaoxing/selectors.js";
import { wait, sleep, assert } from "@injected/utils/async.js";

/**
 * @typedef {{ el: HTMLElement, max: number }} ScrollTarget
 */

/**
 * 递归收集所有可滚动元素（含嵌套 iframe 内的渲染容器）。
 * @param {Window} win
 * @param {ScrollTarget[]} out
 * @param {number} depth
 * @returns {ScrollTarget[]}
 */
const collectScrollables = (win, out, depth) => {
  if (depth > 4) return out;
  let doc = null;
  try {
    doc = win.document;
  } catch (error) {
    return out;
  }
  if (!doc) return out;

  const candidates = [doc.documentElement, doc.body, doc.scrollingElement];
  for (const node of candidates) {
    const el = /** @type {HTMLElement|null} */ (node);
    if (!el) continue;
    const max = el.scrollHeight - el.clientHeight;
    if (max > 30) out.push({ el, max });
  }

  for (const frame of doc.querySelectorAll("iframe")) {
    try {
      collectScrollables(frame.contentWindow, out, depth + 1);
    } catch (error) {}
  }
  return out;
};

/**
 * 把所有可滚动容器滚到底部，触发 scroll 事件并回读位置。
 * @param {Window} win
 * @returns {boolean} 是否至少有一个容器到达底部
 */
const scrollAllToBottom = (win) => {
  const targets = collectScrollables(win, [], 0);
  let reached = false;
  for (const { el, max } of targets) {
    try {
      el.scrollTop = max;
      el.dispatchEvent(new Event("scroll", { bubbles: true }));
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 10) reached = true;
    } catch (error) {}
  }
  try {
    win.scrollTo({ top: 999999, behavior: "auto" });
  } catch (error) {}
  return reached;
};

/**
 * 等待 PDF 框架并滚动到底部，完成标记由任务调度等待。
 * @param {Document} taskDoc PDF 任务点文档。
 * @returns {Promise<void>}
 */
export const handlePDF = async (taskDoc) => {
  console.info("开始处理PDF任务点");
  const pdfDoc = await wait.iframeDoc(
    null,
    SELECTORS.pdf.iframeId,
    taskDoc,
    "获取 PDF 框架文档超时",
  );

  const isScrolled = await wait.until(() => {
    const reached = scrollAllToBottom(pdfDoc.defaultView || window);
    return reached ? true : null;
  });

  if (!isScrolled) throw new Error("多次尝试后 PDF 仍未滚动");

  // 部分课件按停留时长判定，滚动到底后再保持片刻并回到顶部，模拟正常阅读。
  await sleep(3000);
  try {
    const targets = collectScrollables(pdfDoc.defaultView || window, [], 0);
    for (const { el } of targets) el.scrollTop = 0;
    await sleep(1500);
    scrollAllToBottom(pdfDoc.defaultView || window);
  } catch (error) {}

  console.info("PDF任务点处理完成");

  if (config.debugTaskTypes.includes("PDF")) {
    assert(
      await confirm(
        "[DEBUG] PDF 任务点自动滚动完成。点击 [确定] 继续，点击 [取消] 中断。",
      ),
      "调试中断：用户取消了 PDF 任务点",
    );
  }
};
