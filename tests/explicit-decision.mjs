import assert from "node:assert/strict";

export async function checkExplicitDecision(field) {
  await field.evaluate(input => {
    input.form.requestSubmit();
  });
  await checkExplicitSubmit(field);
}

export async function checkExplicitSubmit(field) {
  await field.evaluate(input => {
    input.form.addEventListener("submit", () => { input.dataset.submitted = "yes"; }, { once: true });
  });
  await field.press("Enter");
  assert.equal(await field.getAttribute("data-submitted"), null);
}
