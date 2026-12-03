import { config } from "@injected/chaoxing/runtime.js";
import { wait, sleep } from "@injected/utils/async.js";
import { invoke, confirm } from "@injected/utils/backend.js";
import { answerPage } from "@injected/chaoxing/questions/page.js";
import { SELECTORS } from "@injected/chaoxing/selectors.js";
const page =
  /** @type {Window & typeof globalThis & {saveWork(options: {silentSuccess: boolean, success(): void, failure(data: {msg: string}): void}): void}} */ (
    window
  );

const saveWork = () =>
  new Promise((resolve, reject) => {
    page.saveWork({
      silentSuccess: true,
      success: () => resolve(undefined),
      failure: (data) => reject(new Error(data.msg)),
    });
  });

/**
 * 在页面上查找提交确认弹窗里的“提交”按钮，跳过页面本身的提交按钮。
 * @returns {HTMLElement|null}
 */
const findConfirmSubmit = () => {
  const nodes = /** @type {HTMLElement[]} */ (
    Array.from(
      document.querySelectorAll(SELECTORS.workExam.submit.confirmCandidates),
    )
  );
  const visible = nodes.filter((el) => {
    if (!/^提交$/.test((el.textContent || "").trim())) return false;
    if (el.classList.contains("completeBtn")) return false;
    return el.offsetParent !== null;
  });
  return (
    visible.find((el) =>
      el.closest("[class*='pop'], [class*='Pop'], .maskDiv, .layui-layer"),
    ) ??
    visible[0] ??
    null
  );
};

/**
 * 点击页面提交按钮，并在出现二次确认弹窗时点击确认，等待进入结果页。
 * @returns {Promise<void>}
 */
const submitWork = async () => {
  const { submit } = SELECTORS.workExam;
  const button = await wait.element(null, submit.button, document, false);
  if (!button) return;
  button.click();
  if (
    await wait.until(
      () => window.location.pathname.includes(submit.donePath) || null,
      4000,
    )
  )
    return;
  const confirmButton = await wait.until(findConfirmSubmit, 10000, 250);
  if (!confirmButton) return;
  confirmButton.click();
  await wait.until(
    () =>
      window.location.pathname.includes(submit.donePath) ||
      submit.doneText.test(document.body.innerText),
    30000,
    500,
  );
};

/**
 * 确认启动后提取整份作业、请求后端求解、填写并暂存；全部题目作答后自动提交。
 * @returns {Promise<void>}
 */
export const main = async () => {
  if (!invoke) {
    await confirm("未检测到后端，无法自动答题。");
    return;
  }
  /** @type {string[]} */
  let skipped;
  try {
    config.switchingCd = (await invoke("options")).switchingCd ?? null;
    if (
      !(await confirm(
        "是否开始作业答题？答案填写完成后将自动提交，无需再手动确认。\n\n含图片的题目需要当前模型支持视觉输入；否则图片可能被忽略，答案可能不准确。",
      ))
    )
      return;
    const form = await wait.element(null, SELECTORS.workExam.form, document);
    skipped = await answerPage(form, SELECTORS.workExam, true);
    await saveWork();
    if (skipped.length) {
      await confirm(
        `有 ${skipped.length} 道题需要人工处理，已暂存，未自动提交；请核对后自行提交。\n\n需人工处理的题号：${skipped.join("、")}`,
      );
      return;
    }
    await sleep(1500, 20);
    await submitWork();
  } catch (error) {
    console.error("作业处理失败", error);
    await confirm(
      `作业处理失败：${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  if (
    window.location.pathname.includes(SELECTORS.workExam.submit.donePath) ||
    SELECTORS.workExam.submit.doneText.test(document.body.innerText)
  )
    return;
  await confirm(
    `答案已填写并暂存，但自动提交未完成，请自行提交；如有图片题，请确认当前模型具备视觉能力。\n\n如果发现大量题目未作答或未保存，可尝试在课程设置（Course）中调长等待时间（Delay），再重新填写。`,
  );
};
