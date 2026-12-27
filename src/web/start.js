init().catch((e) => {
  page.textContent = e.message;
  console.error(e);
});
