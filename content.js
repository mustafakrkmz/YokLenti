/* ==========================================================================
   YokLenti Content Script - YÖK Thesis Center Assistant (Lazy Loading Optimized)
   ========================================================================== */

(function () {
  console.log("YokLenti content script initialized!");

  let referenceData = {};
  let thesisDetailsCache = {};
  let isPanelInjected = false;
  let cardObserver = null;
  let exportFormatPref = "csv";
  let activeFilters = {
    searchQuery: "",
    university: "ALL",
    advisor: "ALL",
    thesisType: "ALL",
    language: "ALL",
    permission: "ALL",
    yearMin: "",
    yearMax: ""
  };

  // 1. Turkish Case-Insensitive & Diacritic Normalization
  function normalizeTurkish(str) {
    if (!str) return "";
    return str
      .toLocaleLowerCase("tr-TR")
      .replace(/ı/g, "i")
      .replace(/ş/g, "s")
      .replace(/ç/g, "c")
      .replace(/ğ/g, "g")
      .replace(/ü/g, "u")
      .replace(/ö/g, "o")
      .trim();
  }

  // Helper to strip HTML tags and decode basic HTML entities
  function cleanText(str) {
    if (!str) return "";
    let cleaned = str.replace(/<[^>]*>/g, ""); // Strip all HTML tags
    cleaned = cleaned
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
    return cleaned.replace(/\s+/g, " ").trim();
  }

  // Helper to check if a thesis card details are currently expanded/visible
  function isCardExpanded(card) {
    // Check if the card contains any td with "Danışman:" or "Yer Bilgisi:"
    const cells = Array.from(card.querySelectorAll("td"));
    const hasDetails = cells.some(cell => {
      const txt = cell.textContent;
      return txt.includes("Danışman:") || txt.includes("Yer Bilgisi:") || txt.includes("Ozet") || txt.includes("Özet");
    });
    if (!hasDetails) return false;

    const detailsTd = card.querySelector("#td0") || card.querySelector("#td1");
    const detailsTable = card.querySelector("table");
    const target = detailsTd || detailsTable;
    if (!target) return false;
    return target.offsetParent !== null; // true if displayed in DOM, false if display:none
  }

  // Regex constructor for case-insensitive Turkish highlighting
  function getHighlightRegex(query) {
    let pattern = escapeRegExp(query);
    pattern = pattern
      .replace(/[iıİI]/g, "[iıİI]")
      .replace(/[sşSŞ]/g, "[sşSŞ]")
      .replace(/[cçCÇ]/g, "[cçCÇ]")
      .replace(/[gğGĞ]/g, "[gğGĞ]")
      .replace(/[uüUÜ]/g, "[uüUÜ]")
      .replace(/[oöOÖ]/g, "[oöOÖ]");
    return new RegExp(`(${pattern})`, "gi");
  }

  // 2. Debounce helper to prevent lag on keypresses
  function debounce(func, wait) {
    let timeout;
    return function (...args) {
      clearTimeout(timeout);
      timeout = setTimeout(() => func.apply(this, args), wait);
    };
  }

  // 3. Initialize Eklenti
  function init() {

    const resultCards = document.querySelectorAll(".result-card");
    if (resultCards.length === 0) {
      const observer = new MutationObserver((mutations, obs) => {
        if (document.querySelectorAll(".result-card").length > 0) {
          obs.disconnect();
          setupExtension();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    } else {
      setupExtension();
    }
  }

  // 4. Setup Extension UI & Handlers
  function setupExtension() {
    if (isPanelInjected) return;
    isPanelInjected = true;

    parseReferenceData();
    injectPanel();
    processResultCards();
    setupLazyLoading(); // 100% performance: only load details for visible cards

    // Auto-expand on load if enabled in settings
    chrome.storage.local.get({ autoExpand: false, exportFormat: "csv" }, (settings) => {
      exportFormatPref = settings.exportFormat;
      if (settings.autoExpand) {
        autoExpandAll();
      }
    });

    setupMutationObserver();
    updateToggleButtonState();
  }


  // 5. Parse referenceData from Page scripts
  function parseReferenceData() {
    const scripts = Array.from(document.querySelectorAll("script"));
    for (let script of scripts) {
      const text = script.textContent;
      if (text.includes("const referenceData =")) {
        try {
          const match = text.match(/const\s+referenceData\s*=\s*(\{[\s\S]+?\});/);
          if (match) {
            let rawObj = match[1];
            rawObj = rawObj.replace(/,(\s*[}\]])/g, "$1");
            referenceData = JSON.parse(rawObj);
            console.log("YokLenti: Parsed referenceData with", Object.keys(referenceData).length, "items.");
          }
        } catch (e) {
          console.error("YokLenti: referenceData JSON parsing failed:", e);
        }
        break;
      }
    }
  }

  // 6. Inject Control Panel BEFORE the first card
  function injectPanel() {
    const firstCard = document.querySelector(".result-card");
    if (!firstCard) return;

    const parent = firstCard.parentNode;
    
    // Create Filter Panel
    const panel = document.createElement("div");
    panel.className = "yoklenti-panel yoklenti-filters-hidden";
    panel.innerHTML = `
      <div class="yoklenti-panel-header">
        <div class="yoklenti-logo">
          <svg viewBox="0 0 24 24">
            <path d="M12 3L1 9l11 6 9-4.91V17h2V9L12 3z"/>
            <path d="M11 18.87l-6-3.27v-3L11 16v2.87zm2 0V16l6-3.4v3l-6 3.27z"/>
          </svg>
          Yöklenti <span style="font-weight: 300; font-size: 13px; color: var(--yok-slate-600);">Tez Arama Asistanı</span>
        </div>
        <div class="yoklenti-panel-actions">
          <button id="yoklenti-btn-toggle" class="yoklenti-btn" data-action="expand">Tümünü Aç/Kapa</button>
          <button id="yoklenti-btn-filters" class="yoklenti-btn">Filtreleri Göster</button>
          <button id="yoklenti-btn-export" class="yoklenti-btn yoklenti-btn-success">
            <svg style="width:16px;height:16px;fill:currentColor" viewBox="0 0 24 24">
              <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>
            </svg>
            Sonuçları İndir
          </button>
        </div>
      </div>
      
      <div class="yoklenti-filters-grid">
        <div class="yoklenti-filter-group yoklenti-input-search">
          <label>Kelime ile Filtrele</label>
          <input type="text" id="yok-filter-search" class="yoklenti-input" placeholder="Tez adı, yazar, danışman, özet veya dizin terimlerinde ara...">
        </div>
        <div class="yoklenti-filter-group">
          <label>Üniversite</label>
          <select id="yok-filter-uni" class="yoklenti-select">
            <option value="ALL">Tüm Üniversiteler</option>
          </select>
        </div>
        <div class="yoklenti-filter-group">
          <label>Danışman</label>
          <select id="yok-filter-advisor" class="yoklenti-select">
            <option value="ALL">Tüm Danışmanlar</option>
          </select>
        </div>
        <div class="yoklenti-filter-group">
          <label>Tez Türü</label>
          <select id="yok-filter-type" class="yoklenti-select">
            <option value="ALL">Tüm Türler</option>
          </select>
        </div>
        <div class="yoklenti-filter-group">
          <label>Dil</label>
          <select id="yok-filter-lang" class="yoklenti-select">
            <option value="ALL">Tüm Diller</option>
          </select>
        </div>
        <div class="yoklenti-filter-group">
          <label>Erişim İzni</label>
          <select id="yok-filter-permit" class="yoklenti-select">
            <option value="ALL">Tüm İzinler</option>
            <option value="YES">İzinli (PDF İndirilebilir)</option>
            <option value="NO">İzinsiz (PDF Kapalı)</option>
          </select>
        </div>
        <div class="yoklenti-filter-group">
          <label>Yıl Aralığı</label>
          <div style="display:flex; gap:6px">
            <input type="number" id="yok-filter-year-min" class="yoklenti-input" placeholder="Min" min="1900" style="width:50%">
            <input type="number" id="yok-filter-year-max" class="yoklenti-input" placeholder="Max" min="1900" style="width:50%">
          </div>
        </div>
      </div>
      
      <div class="yoklenti-stats-row">
        <div class="yoklenti-stat-badge">Toplam Tez: <strong id="yok-stat-total">0</strong></div>
        <div class="yoklenti-stat-badge">Filtrelenen: <strong id="yok-stat-filtered">0</strong></div>
        <div class="yoklenti-stat-badge">İzinli: <strong id="yok-stat-permitted">0</strong></div>
        <div class="yoklenti-stat-badge">Doktora: <strong id="yok-stat-phd">0</strong></div>
        <span id="yok-dynamic-warning" style="display:none; font-size: 11px; color: #ef4444; font-weight: 500; margin-left: auto; background: #fee2e2; padding: 2px 6px; border-radius: 4px;">
          (Çok genel bir arama yaptınız. Sayfa kararsız davranabilir. Lütfen aramanızı daraltacak kelimeler seçin.)
        </span>
      </div>
    `;
    
    parent.insertBefore(panel, firstCard);

    populateStaticFilters();

    // Event Listeners
    document.getElementById("yoklenti-btn-toggle").addEventListener("click", handleToggleButtonClick);
    document.getElementById("yoklenti-btn-export").addEventListener("click", exportToCSV);
    
    // Manual Filters Show/Hide button listener
    document.getElementById("yoklenti-btn-filters").addEventListener("click", () => {
      const p = document.querySelector(".yoklenti-panel");
      const btn = document.getElementById("yoklenti-btn-filters");
      if (p && btn) {
        p.classList.toggle("yoklenti-filters-hidden");
        const isHidden = p.classList.contains("yoklenti-filters-hidden");
        btn.textContent = isHidden ? "Filtreleri Göster" : "Filtreleri Gizle";
      }
    });

    const searchInput = document.getElementById("yok-filter-search");
    searchInput.addEventListener("input", debounce((e) => {
      activeFilters.searchQuery = normalizeTurkish(e.target.value);
      applyFilters();
    }, 300));
    
    document.getElementById("yok-filter-uni").addEventListener("change", (e) => {
      activeFilters.university = e.target.value;
      applyFilters();
    });
    document.getElementById("yok-filter-advisor").addEventListener("change", (e) => {
      activeFilters.advisor = e.target.value;
      applyFilters();
    });
    document.getElementById("yok-filter-type").addEventListener("change", (e) => {
      activeFilters.thesisType = e.target.value;
      applyFilters();
    });
    document.getElementById("yok-filter-lang").addEventListener("change", (e) => {
      activeFilters.language = e.target.value;
      applyFilters();
    });
    document.getElementById("yok-filter-permit").addEventListener("change", (e) => {
      activeFilters.permission = e.target.value;
      applyFilters();
    });
    
    const yearMinInput = document.getElementById("yok-filter-year-min");
    const yearMaxInput = document.getElementById("yok-filter-year-max");
    
    const currentYear = new Date().getFullYear();
    yearMaxInput.value = currentYear;
    yearMaxInput.max = currentYear;
    yearMinInput.max = currentYear;
    
    // Set initial filter value since we defaulted max to currentYear
    activeFilters.yearMax = currentYear.toString();

    const onYearChange = debounce(() => {
      if (yearMinInput.value && parseInt(yearMinInput.value) > currentYear) yearMinInput.value = currentYear;
      if (yearMaxInput.value && parseInt(yearMaxInput.value) > currentYear) yearMaxInput.value = currentYear;

      activeFilters.yearMin = yearMinInput.value;
      activeFilters.yearMax = yearMaxInput.value;
      applyFilters();
    }, 300);
    yearMinInput.addEventListener("input", onYearChange);
    yearMaxInput.addEventListener("input", onYearChange);
  }

  // 7. Populate Dynamic Dropdowns with Static referenceData
  function populateStaticFilters() {
    const unis = new Set();
    const types = new Set();
    const langs = new Set();

    Object.values(referenceData).forEach(item => {
      const meta = item.meta || {};
      if (meta.yer) {
        const uniName = meta.yer.replace(/\s*\/+$/, "").trim();
        if (uniName) unis.add(uniName);
      }
      if (meta.type) {
        const typeName = meta.type.trim();
        if (typeName) types.add(typeName);
      }
      if (meta.lang) {
        const langName = meta.lang.trim();
        if (langName) langs.add(langName);
      }
    });

    const uniSelect = document.getElementById("yok-filter-uni");
    const typeSelect = document.getElementById("yok-filter-type");
    const langSelect = document.getElementById("yok-filter-lang");

    Array.from(unis).sort().forEach(uni => {
      const opt = document.createElement("option");
      opt.value = uni;
      opt.textContent = uni;
      uniSelect.appendChild(opt);
    });

    Array.from(types).sort().forEach(t => {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      typeSelect.appendChild(opt);
    });

    Array.from(langs).sort().forEach(l => {
      const opt = document.createElement("option");
      opt.value = l;
      opt.textContent = l;
      langSelect.appendChild(opt);
    });
  }

  // 8. Process individual thesis cards
  function processResultCards() {
    const cards = document.querySelectorAll(".result-card");
    
    cards.forEach(card => {
      const index = card.getAttribute("data-index");
      const kayitNo = card.getAttribute("data-kayitno");
      const tezNoEnc = card.getAttribute("data-tezno");

      if (!kayitNo || !tezNoEnc) return;

      addPermissionBadge(card);
      injectZoteroButton(card);
      setupCardDetailsObserver(card, index, kayitNo, tezNoEnc);
    });

    updateStats();
  }

  // 9. Inject Permission Badges
  function addPermissionBadge(card) {
    let isPermitted = false;
    
    const htmlStr = card.innerHTML.replace(/\s+/g, '').toLowerCase();
    const hasUnpermittedText = htmlStr.includes('yayınlanmaiznibulunmamaktadır') || 
                               htmlStr.includes('yayinlanmaiznibulunmamaktadir') ||
                               htmlStr.includes('tübess') ||
                               htmlStr.includes('tubess');

    // 1. Broadly check for any element that indicates 'İzinsiz'
    // This includes specific text phrases in attributes, lock images, or the specific Info SVG used by YÖK.
    const hasUnpermittedIndicator = card.querySelector(
      "[title='bilgi' i], [title='Bilgi' i], [alt='bilgi' i], [alt='Bilgi' i], " +
      "[title*='yayınlanma izni' i], [data-original-title*='yayınlanma izni' i], " +
      "[onclick*='yayınlanma izni' i], [onclick*='tubess' i], [onclick*='tübess' i], " +
      "img[src*='lock' i], img[src*='kilit' i], img[src*='kapali' i], input[src*='lock' i], input[src*='kilit' i], " +
      "circle"
    ) !== null || hasUnpermittedText;
    
    // 2. Broadly check for any element that indicates 'İzinli'
    // src containing pdf/acrobat (for img or input type=image). We removed class*='pdf' because YÖK uses lazy-pdf for loading containers.
    const hasPermittedIndicator = card.querySelector(
      "[src*='pdf' i], [src*='acrobat' i]"
    ) !== null;
    
    // 3. Fallback: check if there's a link to tezgoster (since download links use this)
    const hasTezGosterLink = card.querySelector("a[href*='tezgoster' i]") !== null;

    // VERY IMPORTANT: Unpermitted check MUST come first. 
    // Sometimes YÖK hides PDF icons or adds generic pdf classes to all rows.
    if (hasUnpermittedIndicator) {
      isPermitted = false;
    } else if (hasPermittedIndicator) {
      isPermitted = true;
    } else {
      // If no explicit icons, default to true if it has a tezgoster link and NO unpermitted indicators.
      isPermitted = hasTezGosterLink;
    }

    const newPermitted = isPermitted ? "YES" : "NO";
    const currentPermitted = card.getAttribute("data-permitted");
    let badge = card.querySelector(".yoklenti-permit-badge");

    if (currentPermitted === newPermitted && badge) {
      return; // No change needed, avoids infinite loops
    }

    if (!badge) {
      badge = document.createElement("div");
      card.appendChild(badge);
    }
    
    badge.className = "yoklenti-permit-badge";
    
    if (isPermitted) {
      badge.className += " yoklenti-permit-badge-yes";
      badge.innerHTML = `
        <svg style="width:12px;height:12px;fill:currentColor" viewBox="0 0 24 24">
          <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
        </svg>
        İzinli (PDF)
      `;
      card.setAttribute("data-permitted", "YES");
    } else {
      badge.className += " yoklenti-permit-badge-no";
      badge.innerHTML = `
        <svg style="width:12px;height:12px;fill:currentColor" viewBox="0 0 24 24">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>
        </svg>
        İzinsiz
      `;
      card.setAttribute("data-permitted", "NO");
    }
  }

  // 10. Observer to listen for YÖK dynamic detail loadings inside cards
  function setupCardDetailsObserver(card, index, kayitNo, tezNoEnc) {
    const observer = new MutationObserver((mutations) => {
      let detailsChanged = false;
      let badgeNeedsUpdate = false;
      for (let mutation of mutations) {
        if (mutation.type === "childList") {
          extractLoadedDetails(card, kayitNo);
          detailsChanged = true;
          badgeNeedsUpdate = true;
        } else if (mutation.type === "attributes" && (mutation.attributeName === "style" || mutation.attributeName === "class")) {
          detailsChanged = true;
        }
      }
      if (badgeNeedsUpdate) {
        addPermissionBadge(card);
      }
      if (detailsChanged) {
        updateToggleButtonState();
      }
    });

    observer.observe(card, { 
      childList: true, 
      subtree: true, 
      attributes: true, 
      attributeFilter: ["style", "class"] 
    });
  }

  // 11. Viewport-based lazy loading to only fetch details for visible cards on screen
  function setupLazyLoading() {
    if (cardObserver) {
      cardObserver.disconnect();
    }

    cardObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const card = entry.target;
          const kayitNo = card.getAttribute("data-kayitno");
          const tezNoEnc = card.getAttribute("data-tezno");

          if (kayitNo && tezNoEnc && !thesisDetailsCache[kayitNo]) {
            fetchSingleThesisDetails(card, kayitNo, tezNoEnc);
          }
          
          cardObserver.unobserve(card); // stop observing once load has started
        }
      });
    }, {
      rootMargin: "150px" // Load details slightly before card scrolls into viewport
    });

    const cards = document.querySelectorAll(".result-card");
    cards.forEach(card => {
      cardObserver.observe(card);
    });
  }

  // Helper to fetch details for a single card, update cache, dropdowns, and citations
  async function fetchSingleThesisDetails(card, kayitNo, tezNoEnc) {
    try {
      const response = await fetch(`tezBilgiDetay.jsp?kayitNo=${kayitNo}&tezNo=${tezNoEnc}`);
      if (!response.ok) throw new Error("Details fetch failed");
      const data = await response.json();

      const rawAdvisor = data.danisman || "";
      const cleanAdvisor = cleanText(rawAdvisor.replace(/Danışman:/i, ""));
      const location = cleanText(data.yer ? data.yer.replace(/Yer Bilgisi:/i, "") : "");

      thesisDetailsCache[kayitNo] = {
        advisor: cleanAdvisor,
        location: location,
        abstractTr: cleanText(data.trOzet || ""),
        abstractEn: cleanText(data.enOzet || ""),
        keywordsTr: cleanText(data.anahtarKelimeTr ? data.anahtarKelimeTr.replace(/Dizin:/i, "").replace(/Anahtar Kelimeler:/i, "") : ""),
        keywordsEn: cleanText(data.anahtarKelimeEn ? data.anahtarKelimeEn.replace(/Dizin:/i, "").replace(/Anahtar Kelimeler:/i, "") : ""),
        citations: {
          apa: cleanText(data.apa_ref || ""),
          ieee: cleanText(data.ieee_ref || ""),
          mla: cleanText(data.mla_ref || ""),
          chicago: cleanText(data.chicago_ref || ""),
          harvard: cleanText(data.harvard_ref || "")
        }
      };

      if (cleanAdvisor) {
        const individualAdvisors = cleanAdvisor.split(";");
        individualAdvisors.forEach(adv => {
          const trimmed = adv.trim();
          if (trimmed) {
            updateAdvisorFilterDropdown(trimmed);
          }
        });
      }


      
      // Highly Optimized UI Update:
      updateStats();
      
      // Only re-apply filters if active query matches abstracts or specific advisors
      if (activeFilters.advisor !== "ALL" || activeFilters.searchQuery !== "") {
        applyFilters();
      } else {
        updateToggleButtonState();
      }

    } catch (e) {
      console.error(`YokLenti: Failed preloading details for card ${kayitNo}:`, e);
    }
  }

  // 12. Extract Loaded details (fallback for observer)
  function extractLoadedDetails(card, kayitNo) {
    if (thesisDetailsCache[kayitNo]) return;

    const cells = Array.from(card.querySelectorAll("td"));
    if (cells.length === 0) return;

    let advisor = "";
    let location = "";
    
    cells.forEach(cell => {
      const txt = cell.textContent.trim();
      if (txt.includes("Danışman:")) {
        advisor = cleanText(txt.replace(/Danışman:/i, ""));
      } else if (txt.includes("Yer Bilgisi:")) {
        location = cleanText(txt.replace(/Yer Bilgisi:/i, ""));
      }
    });

    const abstractTr = card.querySelector("#td0");
    const abstractEn = card.querySelector("#td1");
    
    const trOzet = abstractTr ? cleanText(abstractTr.textContent) : "";
    const enOzet = abstractEn ? cleanText(abstractEn.textContent) : "";

    thesisDetailsCache[kayitNo] = {
      advisor: advisor,
      location: location,
      abstractTr: trOzet,
      abstractEn: enOzet
    };

    if (advisor) {
      const individualAdvisors = advisor.split(";");
      individualAdvisors.forEach(adv => {
        const trimmed = adv.trim();
        if (trimmed) {
          updateAdvisorFilterDropdown(trimmed);
        }
      });
    }
  }

  // 13. Dynamically add new advisor to the Filter dropdown list
  function updateAdvisorFilterDropdown(advisorName) {
    const select = document.getElementById("yok-filter-advisor");
    if (!select) return;

    const cleanName = advisorName.trim();
    if (!cleanName) return;

    const exists = Array.from(select.options).some(opt => opt.value === cleanName);
    if (!exists) {
      const opt = document.createElement("option");
      opt.value = cleanName;
      opt.textContent = cleanName;
      
      let inserted = false;
      for (let i = 1; i < select.options.length; i++) {
        if (select.options[i].text.localeCompare(cleanName, "tr") > 0) {
          select.add(opt, select.options[i]);
          inserted = true;
          break;
        }
      }
      if (!inserted) {
        select.appendChild(opt);
      }
    }
  }

  // 14. Inject Zotero/Mendeley Export Button
  function injectZoteroButton(card) {
    if (card.querySelector(".yoklenti-zotero-btn")) return;

    const btnGroup = card.querySelector(".button-group");
    if (!btnGroup) return;

    const zoteroBtn = document.createElement("button");
    zoteroBtn.className = "sub-btn yoklenti-zotero-btn";
    zoteroBtn.style.backgroundColor = "#0f172a";
    zoteroBtn.style.color = "#fff";
    zoteroBtn.style.borderColor = "#0f172a";
    zoteroBtn.style.marginLeft = "4px";
    zoteroBtn.innerHTML = `
      <svg style="width:14px;height:14px;fill:currentColor;vertical-align:middle;margin-right:4px;margin-bottom:2px;" viewBox="0 0 24 24">
        <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/>
      </svg>
      Mendeley/Zotero (.ris)
    `;

    zoteroBtn.addEventListener("click", () => {
      const index = card.getAttribute("data-index");
      const kayitNo = card.getAttribute("data-kayitno");
      
      const meta = referenceData[index] ? referenceData[index].meta || {} : {};
      const cached = thesisDetailsCache[kayitNo] || {};

      const titleTr = card.querySelector(".card-title")?.textContent.trim() || "";
      const rawAuthor = meta.author || "";
      const year = meta.year || "";
      const abstractTr = cached.abstractTr || "";

      const toTitleCaseTr = (str) => {
        if (!str) return "";
        return str.toLocaleLowerCase('tr-TR').split(/\s+/).map(word => {
          if (!word) return "";
          return word.charAt(0).toLocaleUpperCase('tr-TR') + word.slice(1);
        }).join(' ');
      };

      const formattedAuthor = toTitleCaseTr(rawAuthor);

      const thesisTypeRaw = meta.type ? meta.type.trim() : "";
      let formattedThesisType = toTitleCaseTr(thesisTypeRaw);
      if (formattedThesisType && !formattedThesisType.toLocaleLowerCase('tr-TR').includes("tezi")) {
        formattedThesisType += " Tezi";
      }

      // cached.location contains the full string including the institute. meta.yer often only has university.
      const rawYer = cached.location || meta.yer || "";
      const yerParts = rawYer.split('/').map(s => s.trim());
      const uniPart = yerParts[0] || "";
      const instPart = yerParts[1] || "";
      const publisherRaw = (uniPart + " " + instPart).trim();
      const formattedPublisher = toTitleCaseTr(publisherRaw);

      // Build standard RIS string
      const risContent = [
        "TY  - THES",
        `T1  - ${titleTr}`,
        `AU  - ${formattedAuthor}`,
        `PY  - ${year}`,
        `PB  - ${formattedPublisher}`,
        `M3  - ${formattedThesisType}`,
        `M1  - ${formattedThesisType}`,
        `U4  - ${formattedThesisType}`,
        `AB  - ${abstractTr}`,
        "ER  - "
      ].join("\r\n");

      const blob = new Blob([risContent], { type: "application/x-research-info-systems;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      
      const safeTitle = titleTr.replace(/[^a-zA-ZğüşıöçĞÜŞİÖÇ0-9]/g, "_").replace(/_+/g, "_").slice(0, 10);
      const fileName = `${safeTitle}_${year}.ris`;

      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", fileName);
      
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    });

    btnGroup.appendChild(zoteroBtn);
  }

  // 15. Dynamic toggle button logic
  function handleToggleButtonClick() {
    const btn = document.getElementById("yoklenti-btn-toggle");
    if (!btn) return;

    const currentAction = btn.getAttribute("data-action") || "expand";
    
    if (currentAction === "expand") {
      autoExpandAll();
      btn.setAttribute("data-action", "collapse");
    } else {
      autoCollapseAll();
      btn.setAttribute("data-action", "expand");
    }
  }

  // 16. Evaluate and update toggle button action state based on visible cards state
  function updateToggleButtonState() {
    const btn = document.getElementById("yoklenti-btn-toggle");
    if (!btn) return;

    const visibleCards = Array.from(document.querySelectorAll(".result-card"))
      .filter(card => card.style.display !== "none");

    if (visibleCards.length === 0) {
      btn.setAttribute("data-action", "expand");
      return;
    }

    const allExpanded = visibleCards.every(card => {
      return isCardExpanded(card);
    });

    if (allExpanded) {
      btn.setAttribute("data-action", "collapse");
    } else {
      btn.setAttribute("data-action", "expand");
    }
  }

  // 17. Auto-Expand All details (Only targets visible cards)
  function autoExpandAll() {
    console.log("YokLenti: Auto expanding visible cards...");
    const cards = document.querySelectorAll(".result-card");
    
    let clickDelay = 0;
    cards.forEach((card) => {
      if (card.style.display === "none") return;

      const toggleBtn = Array.from(card.querySelectorAll("button, a, [role='button']"))
        .find(el => {
          const txt = el.textContent.trim().toLowerCase();
          return txt.includes("künye") || txt.includes("künyesi") || txt.includes("detay");
        });

      if (toggleBtn) {
        const isExpanded = isCardExpanded(card);
        if (!isExpanded) {
          setTimeout(() => {
            toggleBtn.click();
          }, clickDelay);
          clickDelay += 300; 
        }
      }
    });
  }

  // 18. Auto-Collapse All details (Only targets visible cards)
  function autoCollapseAll() {
    console.log("YokLenti: Auto collapsing visible cards...");
    const cards = document.querySelectorAll(".result-card");
    cards.forEach(card => {
      if (card.style.display === "none") return;

      const toggleBtn = Array.from(card.querySelectorAll("button, a, [role='button']"))
        .find(el => {
          const txt = el.textContent.trim().toLowerCase();
          return txt.includes("künye") || txt.includes("künyesi") || txt.includes("detay");
        });

      if (toggleBtn) {
        const isExpanded = isCardExpanded(card);
        if (isExpanded) {
          toggleBtn.click();
        }
      }
    });
  }

  // 19. Real-time filter application (with Turkish Casing support)
  function applyFilters() {
    const cards = document.querySelectorAll(".result-card");
    let visibleCount = 0;
    let permittedCount = 0;
    let phdCount = 0;

    cards.forEach(card => {
      const index = card.getAttribute("data-index");
      const kayitNo = card.getAttribute("data-kayitno");
      
      const meta = referenceData[index] ? referenceData[index].meta || {} : {};
      const cached = thesisDetailsCache[kayitNo] || {};

      let textMatch = true;
      if (activeFilters.searchQuery) {
        const titleTr = normalizeTurkish(card.querySelector(".card-title")?.textContent || "");
        const author = normalizeTurkish(meta.author || "");
        const subject = normalizeTurkish(meta.subject || "");
        const advisor = normalizeTurkish(cached.advisor || "");
        const trOzet = normalizeTurkish(cached.abstractTr || "");
        const enOzet = normalizeTurkish(cached.abstractEn || "");
        const keywordsTr = normalizeTurkish(cached.keywordsTr || "");
        const keywordsEn = normalizeTurkish(cached.keywordsEn || "");
        
        const q = activeFilters.searchQuery;
        
        textMatch = titleTr.includes(q) || 
                    author.includes(q) || 
                    subject.includes(q) || 
                    advisor.includes(q) ||
                    trOzet.includes(q) ||
                    enOzet.includes(q) ||
                    keywordsTr.includes(q) ||
                    keywordsEn.includes(q);

        highlightText(card, q);
      } else {
        removeHighlights(card);
      }

      const cardUni = meta.yer ? meta.yer.replace(/\s*\/+$/, "").trim() : "";
      const uniMatch = activeFilters.university === "ALL" || cardUni === activeFilters.university;

      const cardAdvisor = cached.advisor ? cached.advisor.trim() : "";
      const advisorMatch = activeFilters.advisor === "ALL" || cardAdvisor.includes(activeFilters.advisor);

      const cardType = meta.type ? meta.type.trim() : "";
      const typeMatch = activeFilters.thesisType === "ALL" || cardType === activeFilters.thesisType;

      const cardLang = meta.lang ? meta.lang.trim() : "";
      const langMatch = activeFilters.language === "ALL" || cardLang === activeFilters.language;

      const cardPermit = card.getAttribute("data-permitted") || "NO";
      const permitMatch = activeFilters.permission === "ALL" || cardPermit === activeFilters.permission;

      const cardYear = parseInt(meta.year) || 0;
      let yearMatch = true;
      if (activeFilters.yearMin && cardYear < parseInt(activeFilters.yearMin)) {
        yearMatch = false;
      }
      if (activeFilters.yearMax && cardYear > parseInt(activeFilters.yearMax)) {
        yearMatch = false;
      }

      if (textMatch && uniMatch && advisorMatch && typeMatch && langMatch && permitMatch && yearMatch) {
        card.style.display = "";
        visibleCount++;
        if (cardPermit === "YES") permittedCount++;
        if (cardType.toLowerCase().includes("doktora")) phdCount++;
      } else {
        card.style.display = "none";
      }
    });

    document.getElementById("yok-stat-filtered").textContent = visibleCount;
    document.getElementById("yok-stat-permitted").textContent = permittedCount;
    document.getElementById("yok-stat-phd").textContent = phdCount;

    const warningEl = document.getElementById("yok-dynamic-warning");
    if (warningEl) warningEl.style.display = cards.length > 50 ? "inline-block" : "none";

    updateToggleButtonState();
  }

  // 20. Highlight searched text matches
  function highlightText(card, query) {
    const titleDiv = card.querySelector(".card-title");
    if (titleDiv) {
      const originalText = titleDiv.getAttribute("data-original-text") || titleDiv.textContent;
      if (!titleDiv.getAttribute("data-original-text")) {
        titleDiv.setAttribute("data-original-text", originalText);
      }
      
      if (query) {
        try {
          const regex = getHighlightRegex(query);
          titleDiv.innerHTML = originalText.replace(regex, `<mark class="yoklenti-highlight">$1</mark>`);
        } catch (e) {
          titleDiv.textContent = originalText;
        }
      } else {
        titleDiv.textContent = originalText;
      }
    }
  }

  function removeHighlights(card) {
    const titleDiv = card.querySelector(".card-title");
    if (titleDiv && titleDiv.getAttribute("data-original-text")) {
      titleDiv.textContent = titleDiv.getAttribute("data-original-text");
      titleDiv.removeAttribute("data-original-text");
    }
  }

  function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // 21. Update stats labels
  function updateStats() {
    const cards = document.querySelectorAll(".result-card");
    const total = cards.length;
    let permitted = 0;
    let phd = 0;

    cards.forEach(card => {
      const index = card.getAttribute("data-index");
      const meta = referenceData[index] ? referenceData[index].meta || {} : {};
      const cardType = meta.type || "";
      const cardPermit = card.getAttribute("data-permitted") || "NO";
      
      if (cardPermit === "YES") permitted++;
      if (cardType.toLowerCase().includes("doktora")) phd++;
    });

    document.getElementById("yok-stat-total").textContent = total;
    document.getElementById("yok-stat-filtered").textContent = total;
    document.getElementById("yok-stat-permitted").textContent = permitted;
    document.getElementById("yok-stat-phd").textContent = phd;

    const warningEl = document.getElementById("yok-dynamic-warning");
    if (warningEl) warningEl.style.display = total > 50 ? "inline-block" : "none";
  }

  // 22. MutationObserver to handle dynamically loaded page components or pagination
  function setupMutationObserver() {
    const targetNode = document.body;
    const config = { childList: true, subtree: true };

    const callback = () => {
      const panel = document.querySelector(".yoklenti-panel");
      const cards = document.querySelectorAll(".result-card");
      
      if (cards.length > 0 && !panel) {
        isPanelInjected = false;
        setupExtension();
      }
    };

    const observer = new MutationObserver(callback);
    observer.observe(targetNode, config);
  }

  // 23. Export Filtered Data to Excel-compatible CSV (With On-Demand Preloading)
  async function exportToCSV() {
    const cards = Array.from(document.querySelectorAll(".result-card"))
      .filter(card => card.style.display !== "none");

    if (cards.length === 0) {
      alert("Dışa aktarılacak tez bulunamadı. Filtrelerinizi kontrol edin.");
      return;
    }

    const exportBtn = document.getElementById("yoklenti-btn-export");
    const originalText = exportBtn.innerHTML;
    
    // UI Progress feedback
    exportBtn.disabled = true;
    exportBtn.innerHTML = `
      <svg class="yoklenti-spinner" style="width:16px;height:16px;animation:yok-spin 1s linear infinite;fill:currentColor" viewBox="0 0 24 24">
        <path d="M12 4V2C6.48 2 2 6.48 2 12h2c0-4.41 3.59-8 8-8zm0 16c4.41 0 8-3.59 8-8h2c0 5.52-4.48 10-10 10v-2z"/>
      </svg>
      Veriler Hazırlanıyor...
    `;

    // Add inline styling for spinner animation keyframes if not present
    if (!document.getElementById("yoklenti-spinner-style")) {
      const style = document.createElement("style");
      style.id = "yoklenti-spinner-style";
      style.textContent = `
        @keyframes yok-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `;
      document.head.appendChild(style);
    }

    // Fetch details only for filtered cards that haven't been loaded by scrolling yet
    const pendingCards = cards.filter(card => {
      const kayitNo = card.getAttribute("data-kayitno");
      return !thesisDetailsCache[kayitNo];
    });

    if (pendingCards.length > 0) {
      console.log(`YokLenti: Loading details for ${pendingCards.length} pending cards before CSV export...`);
      const BATCH_SIZE = 3;
      const DELAY_MS = 100;

      for (let i = 0; i < pendingCards.length; i += BATCH_SIZE) {
        const batch = pendingCards.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (card) => {
          const kayitNo = card.getAttribute("data-kayitno");
          const tezNoEnc = card.getAttribute("data-tezno");
          if (kayitNo && tezNoEnc) {
            await fetchSingleThesisDetails(card, kayitNo, tezNoEnc);
          }
        }));

        if (i + BATCH_SIZE < pendingCards.length) {
          await new Promise(resolve => setTimeout(resolve, DELAY_MS));
        }
      }
    }

    // Restore UI state
    exportBtn.disabled = false;
    exportBtn.innerHTML = originalText;

    const headers = [
      "Tez No",
      "Tez Başlığı (TR)",
      "Tez Başlığı (EN)",
      "Yazar",
      "Danışman",
      "Üniversite / Enstitü",
      "Konu",
      "Yıl",
      "Tez Türü",
      "Dil",
      "İzin Durumu",
      "Özet (TR)",
      "Özet (EN)"
    ];

    const rows = cards.map(card => {
      const index = card.getAttribute("data-index");
      const kayitNo = card.getAttribute("data-kayitno");
      
      const meta = referenceData[index] ? referenceData[index].meta || {} : {};
      const cached = thesisDetailsCache[kayitNo] || {};

      const titleTr = card.querySelector(".card-title")?.textContent || "";
      
      const italicInfo = card.querySelector("div.card-info[style*='font-style: italic']");
      const titleEn = italicInfo ? italicInfo.textContent : "";

      let visibleTezNo = "";
      const cardInfos = card.querySelectorAll(".card-info");
      for (let ci of cardInfos) {
        if (ci.textContent.includes("Tez No")) {
          const match = ci.textContent.match(/Tez No[:\s]*([0-9]+)/);
          if (match) {
            visibleTezNo = match[1];
          }
          break;
        }
      }

      const cleanUni = meta.yer ? meta.yer.replace(/\s*\/+$/, "").trim() : "";
      const isPermittedText = card.getAttribute("data-permitted") === "YES" ? "İzinli" : "İzinsiz";

      return [
        visibleTezNo || kayitNo,
        titleTr,
        titleEn,
        meta.author || "",
        cached.advisor || "",
        cleanUni,
        meta.subject || "",
        meta.year || "",
        meta.type || "",
        meta.lang || "",
        isPermittedText,
        cached.abstractTr || "",
        cached.abstractEn || ""
      ];
    });

    const formatCSVField = (field) => {
      const clean = String(field).replace(/"/g, '""');
      return `"${clean}"`;
    };

    let fileContent = "";
    let mimeType = "";
    let fileExtension = "";

    if (exportFormatPref === "json") {
      const jsonObjects = rows.map(row => {
        let obj = {};
        headers.forEach((header, i) => {
          obj[header] = row[i];
        });
        return obj;
      });
      fileContent = JSON.stringify(jsonObjects, null, 2);
      mimeType = "application/json;charset=utf-8;";
      fileExtension = "json";
    } else {
      let csvContent = headers.map(formatCSVField).join(",") + "\r\n";
      rows.forEach(row => {
        csvContent += row.map(formatCSVField).join(",") + "\r\n";
      });
      fileContent = "\ufeff" + csvContent; // BOM for Excel
      mimeType = "text/csv;charset=utf-8;";
      fileExtension = "csv";
    }

    const blob = new Blob([fileContent], { type: mimeType });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement("a");
    link.setAttribute("href", url);
    
    const dateStr = new Date().toISOString().slice(0, 10);
    link.setAttribute("download", `yok_tez_sonuclari_${dateStr}.${fileExtension}`);
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  init();
})();
