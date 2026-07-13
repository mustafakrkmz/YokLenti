/* ==========================================================================
   YokLenti Extension Popup Logic - chrome.storage sync
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const autoExpandCheckbox = document.getElementById("setting-auto-expand");
  const exportFormatSelect = document.getElementById("setting-export-format");

  // 1. Load settings from storage
  chrome.storage.local.get({
    autoExpand: false,
    exportFormat: "csv"
  }, (items) => {
    autoExpandCheckbox.checked = items.autoExpand;
    exportFormatSelect.value = items.exportFormat;
  });

  // 2. Save settings when Auto Expand changes
  autoExpandCheckbox.addEventListener("change", () => {
    chrome.storage.local.set({
      autoExpand: autoExpandCheckbox.checked
    }, () => {
      console.log("YokLenti: Auto expand setting saved as:", autoExpandCheckbox.checked);
    });
  });

  // 3. Save settings when Export Format changes
  exportFormatSelect.addEventListener("change", () => {
    chrome.storage.local.set({
      exportFormat: exportFormatSelect.value
    }, () => {
      console.log("YokLenti: Export format setting saved as:", exportFormatSelect.value);
    });
  });
});
