(() => {
  "use strict";

  const CHANNEL = "ycet-editor";
  // 前端版本：与服务端 VERSION 握手，旧进程残留时提示重启工作台。
  const WORKBENCH_VERSION = "5.1.3";
  const token = new URLSearchParams(location.search).get("token") || "";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = {
    workspace: null,
    currentFileId: null,
    selection: null,
    drafts: new Map(),
    selectMode: false,
    zoom: 100,
    pan: { x: 0, y: 0 },
    collapsedGroupIds: new Set(),
    sidebarCollapsed: true,
    temporarySidebar: false,
    propertyCardOpen: false,
    propertyCardPosition: null,
    propertyCardManual: false,
    theme: "light",
    colorTarget: null,
    editingAnnotation: null,
    latestResultId: null,
    lastSha: new Map(),
    staleDrafts: new Set(),
    remotePanPoint: null,
    previewMetrics: null,
    transform: { rotation: 0, flipX: 1, flipY: 1 },
    effects: [],
    effectBase: { boxShadow: "", filter: "", backdropFilter: "" },
    activeEffectId: null,
    effectDraft: null,
    color: { h: 0, s: 0, v: 100 },
    requests: [],
    activeRequest: null,
    results: [],
    pollTimer: null,
    serviceClosed: false,
    requestRevision: 0,
    dismissedRequestIds: new Set(),
    undoStack: [],
    pendingUndoBatch: null,
    suppressUndoRecord: false,
  };

  const els = {
    layout: $("#layout"), sidebar: $("#sidebar"), tree: $("#file-tree"), search: $("#file-search"),
    frame: $("#preview-frame"), shell: $("#preview-shell"), viewport: $("#canvas-viewport"), empty: $("#empty-state"),
    project: $("#project-name"), selectMode: $("#select-mode"), clearModifications: $("#clear-modifications"),
    selectedPath: $("#selected-path"), selectedName: $("#selected-name"), zoomValue: $("#zoom-value"),
    toast: $("#toast"), tooltip: $("#tooltip"), connectionDot: $("#connection-dot"), connectionCopy: $("#connection-copy"),
    inspector: $("#property-card"), propertyCard: $("#property-card"), propertyCardHead: $("#property-card-head"),
    requestStatus: $("#request-status"), serviceClosed: $("#service-closed"), canvasHint: $("#canvas-hint"),
    annotationComposer: $("#annotation-composer"), annotationComposerCopy: $("#annotation-composer-copy"),
  };

  async function api(path, payload) {
    const response = await fetch(path, {
      method: payload === undefined ? "GET" : "POST",
      headers: { "X-YCET-Token": token, "Content-Type": "application/json" },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      cache: "no-store",
    });
    const body = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
    if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
    return body;
  }

  function toast(copy, kind = "") {
    els.toast.textContent = copy;
    els.toast.className = `toast ${kind}`.trim();
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => els.toast.classList.add("hidden"), 3600);
  }

  function fileById(identifier) {
    return state.workspace?.files.find((item) => item.id === identifier) || null;
  }

  function isActiveRequest(request = state.activeRequest) {
    return Boolean(request && ["pending", "processing"].includes(request.status));
  }

  function isFileLocked(identifier) {
    return Boolean(isActiveRequest() && state.activeRequest.fileIds?.includes(identifier));
  }

  function requireEditable(identifier) {
    if (!isFileLocked(identifier)) return true;
    toast("当前文件正在等待 Agent 处理，暂时不能继续编辑。", "warn");
    return false;
  }

  function draftFor(identifier, create = true) {
    if (!identifier) return null;
    if (!state.drafts.has(identifier) && create) state.drafts.set(identifier, { operations: [], annotations: [], rootFileIds: new Set() });
    return state.drafts.get(identifier) || null;
  }

  function hasDraft(identifier) {
    const draft = draftFor(identifier, false);
    return Boolean(draft && (draft.operations.length || draft.annotations.length));
  }

  function hasRelatedDraft(identifier) {
    return [...state.drafts.values()].some((draft) => (
      (draft.operations.length || draft.annotations.length) && draft.rootFileIds?.has(identifier)
    ));
  }

  function dirtyIds() {
    return [...state.drafts.keys()].filter(hasDraft);
  }

  async function syncDirtyState() {
    updateSendState();
    try {
      await api("/api/session/drafts", { dirtyFileIds: dirtyIds() });
    } catch (error) {
      toast(error.message, "error");
    }
  }

  function fingerprintKey(fingerprint) {
    return `${fingerprint?.pageId || "tool"}|${fingerprint?.elementId || fingerprint?.selector || ""}`;
  }

  function upsertOperation(identifier, operation, key) {
    if (!requireEditable(identifier)) return;
    const file = fileById(identifier);
    if (!file) {
      toast("该嵌套页面未登记到工作区，当前只能查看。", "warn");
      return;
    }
    const draft = draftFor(identifier);
    if (state.selection?.fileId === identifier && state.selection.rootFileId && state.selection.rootFileId !== identifier) {
      draft.rootFileIds.add(state.selection.rootFileId);
    }
    const index = draft.operations.findIndex((item) => item._key === key);
    operation.fileId = identifier;
    operation._key = key;
    if (index >= 0) draft.operations[index] = operation; else draft.operations.push(operation);
    renderTree();
    applyDrafts();
    syncDirtyState();
  }

  function postPreview(type, payload = {}) {
    els.frame.contentWindow?.postMessage({ channel: CHANNEL, version: 1, type, ...payload }, location.origin);
  }

  function operationsForPreview() {
    return [...state.drafts.values()].flatMap((draft) => draft.operations.flatMap((item) => {
      return item.type === "annotation" ? [] : [item];
    }));
  }

  function annotationsForPreview() {
    return [...state.drafts.values()].flatMap((draft) => draft.annotations);
  }

  function applyDrafts() {
    postPreview("apply", { operations: operationsForPreview(), annotations: annotationsForPreview() });
  }

  function persistPreferences() {
    if (!state.workspace) return;
    const groups = state.workspace.groups || [];
    const assignments = Object.fromEntries(state.workspace.files.map((file) => [file.id, file.manualGroup || null]));
    const order = state.workspace.files.map((file) => file.id);
    const zoomByFile = { ...(state.workspace.zoomByFile || {}) };
    if (state.currentFileId) zoomByFile[state.currentFileId] = state.zoom;
    api("/api/workspace/preferences", { groups, assignments, order, currentFileId: state.currentFileId, zoomByFile })
      .then((workspace) => { state.workspace = workspace; })
      .catch((error) => toast(error.message, "error"));
  }

  function groupBuckets(files) {
    const manual = new Map((state.workspace.groups || []).map((group) => [group.id, { ...group, files: [], manual: true }]));
    const automatic = new Map();
    const root = [];
    for (const file of files) {
      if (file.manualGroup && manual.has(file.manualGroup)) manual.get(file.manualGroup).files.push(file);
      else if (file.automaticGroup) {
        if (!automatic.has(file.automaticGroup)) automatic.set(file.automaticGroup, { id: `auto:${file.automaticGroup}`, name: file.automaticGroup, files: [], manual: false });
        automatic.get(file.automaticGroup).files.push(file);
      } else root.push(file);
    }
    const groups = [...manual.values()].sort((a, b) => a.order - b.order);
    groups.push(...[...automatic.values()].sort((a, b) => a.name.localeCompare(b.name)));
    return { root, groups };
  }

  function iconButton(symbol, label, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `icon-button ${className}`.trim();
    button.setAttribute("aria-label", label);
    button.innerHTML = `<svg><use href="/assets/icons.svg#${symbol}" /></svg>`;
    return button;
  }

  function fileRow(file) {
    const row = document.createElement("div");
    row.className = `file-row${file.id === state.currentFileId ? " active" : ""}${hasDraft(file.id) || hasRelatedDraft(file.id) ? " pending" : ""}`;
    row.dataset.fileId = file.id;
    // 文件名在栏内会被省略号截断，悬停时在鼠标旁显示完整名称。
    row.dataset.tooltip = file.name;
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = file.name;
    const source = document.createElement("span");
    source.className = "source-badge";
    // 离线单文件属于普通项目 HTML，不再额外显示“离线”标签；备份与缺失状态优先显示。
    source.textContent = file.missing ? "缺失" : file.backup ? "备份" : file.source === "external" ? "外部" : "";
    if (file.backup) source.classList.add("backup-badge");
    if (!source.textContent) source.classList.add("hidden");
    const actions = document.createElement("span");
    actions.className = "file-actions";
    const open = iconButton("external-link", "在新标签页打开 HTML", "file-open");
    open.addEventListener("click", (event) => {
      event.stopPropagation();
      if (file.missing) return toast("文件已缺失，无法打开。", "warn");
      window.open(`/preview/${encodeURIComponent(file.id)}/?token=${encodeURIComponent(token)}`, "_blank", "noopener");
    });
    const remove = iconButton("trash", "从工作台移除文件", "danger remove-file");
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      confirmAction(
        "从工作台移除文件",
        `确定从工作台移除“${file.name}”吗？仅移除工作台记录，不会删除本地磁盘中的 HTML 文件。该文件未发送的会话草稿也会丢失。`,
        async () => {
          const workspace = await api("/api/workspace/remove", { fileId: file.id });
          state.drafts.delete(file.id);
          state.staleDrafts.delete(file.id);
          state.lastSha.delete(file.id);
          dropUndoForFileIds([file.id]);
          state.workspace = workspace;
          if (!fileById(state.currentFileId)) selectFile(workspace.currentFileId, true);
          else renderTree();
          toast("已从工作台移除文件；本地 HTML 未删除。");
        },
        "移除文件"
      );
    });
    actions.append(open, remove);
    row.innerHTML = '<span class="file-icon" aria-hidden="true"></span>';
    row.append(name, source, actions);
    row.addEventListener("click", () => selectFile(file.id));
    return row;
  }

  function groupNode(group) {
    const section = document.createElement("section");
    section.className = `file-group${state.collapsedGroupIds.has(group.id) ? " collapsed" : ""}`;
    section.dataset.groupId = group.id;
    const row = document.createElement("div");
    row.className = "group-row";
    // 分组名同样可能被截断，悬停时显示完整文件夹名。
    row.dataset.tooltip = group.name;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "group-toggle";
    toggle.innerHTML = '<span class="group-label"><svg aria-hidden="true"><use href="/assets/icons.svg#folder-open"></use></svg><span></span></span><span class="group-count"></span>';
    const updateFolder = () => {
      const collapsed = state.collapsedGroupIds.has(group.id);
      toggle.setAttribute("aria-expanded", String(!collapsed));
      toggle.querySelector("use").setAttribute("href", `/assets/icons.svg#${collapsed ? "folder-closed" : "folder-open"}`);
    };
    updateFolder();
    toggle.querySelector(".group-label span").textContent = group.name;
    toggle.querySelector(".group-count").textContent = group.files.length;
    toggle.addEventListener("click", () => {
      const collapsed = section.classList.toggle("collapsed");
      if (collapsed) state.collapsedGroupIds.add(group.id);
      else state.collapsedGroupIds.delete(group.id);
      updateFolder();
    });
    row.append(toggle);
    const files = document.createElement("div");
    files.className = "group-files";
    group.files.forEach((file) => files.append(fileRow(file)));
    section.append(row, files);
    return section;
  }

  function renderTree() {
    if (!state.workspace) return;
    const query = els.search.value.trim().toLocaleLowerCase();
    const files = state.workspace.files.filter((file) => `${file.name} ${file.path}`.toLocaleLowerCase().includes(query));
    const { root, groups } = groupBuckets(files);
    els.tree.replaceChildren(...root.map(fileRow), ...groups.map(groupNode));
    $("#cleanup-missing-files").classList.toggle("hidden", !state.workspace.files.some((file) => file.missing));
    els.clearModifications.disabled = isFileLocked(state.currentFileId) || !currentFileHasModifications();
    updateEditingLock();
  }

  function confirmAction(title, copy, action, actionCopy = "确认") {
    $("#confirm-title").textContent = title;
    $("#confirm-copy").textContent = copy;
    const button = $("#confirm-action");
    button.textContent = actionCopy;
    button.onclick = () => Promise.resolve(action()).catch((error) => toast(error.message, "error"));
    $("#confirm-dialog").showModal();
  }

  function selectFile(identifier, force = false) {
    const file = fileById(identifier);
    if (!file) {
      state.currentFileId = null;
      els.empty.classList.remove("hidden");
      els.shell.classList.add("hidden");
      renderCanvasHints();
      return;
    }
    if (!force && state.currentFileId === identifier) return;
    state.currentFileId = identifier;
    state.selection = null;
    state.pan = { x: 0, y: 0 };
    state.previewMetrics = null;
    els.shell.style.removeProperty("width");
    state.zoom = Number(state.workspace.zoomByFile?.[identifier] || 100);
    els.empty.classList.toggle("hidden", !file.missing);
    els.shell.classList.toggle("hidden", file.missing);
    clearSelectionPanel();
    resizePreviewShell();
    updateZoom(false);
    if (!file.missing) els.frame.src = `/preview/${encodeURIComponent(identifier)}/?token=${encodeURIComponent(token)}&v=${Date.now()}`;
    renderTree();
    updateEditingLock();
    renderCanvasHints();
    persistPreferences();
  }

  function updateEditingLock() {
    const locked = isFileLocked(state.currentFileId);
    els.propertyCard.classList.toggle("request-file-locked", locked);
    $$("input, select, textarea, button", $(".inspector-scroll", els.propertyCard)).forEach((control) => { control.disabled = locked; });
    $("#reset-current").disabled = locked || !currentFileOperations().length;
    els.clearModifications.disabled = locked || !currentFileHasModifications();
    updateUndoButton();
  }

  function currentFileDraftIds() {
    return [...state.drafts.keys()].filter((identifier) => (
      identifier === state.currentFileId || state.drafts.get(identifier)?.rootFileIds?.has(state.currentFileId)
    ));
  }

  function currentFileOperations() {
    return currentFileDraftIds().flatMap((identifier) => (draftFor(identifier, false)?.operations || []));
  }

  // 当前画布页面（含非框架子页面）是否存在批注、属性草稿或可撤回记录。
  function currentFileHasModifications() {
    const identifiers = currentFileDraftIds();
    const hasDraftContent = identifiers.some((identifier) => {
      const draft = draftFor(identifier, false);
      return Boolean(draft && (draft.operations.length || draft.annotations.length));
    });
    if (hasDraftContent) return true;
    return state.undoStack.some((batch) => batch.some((entry) => identifiers.includes(entry.fileId)));
  }

  // 清空修改：移除当前画布页面的全部批注与属性修改，并让组件回到默认状态。
  function clearCurrentModifications() {
    if (!requireEditable(state.currentFileId)) return;
    const identifiers = currentFileDraftIds();
    identifiers.forEach((identifier) => {
      const draft = state.drafts.get(identifier);
      if (!draft) return;
      draft.operations = [];
      draft.annotations = [];
      if (!draft.rootFileIds?.size) state.drafts.delete(identifier);
    });
    // 撤回栈中属于本页面的记录同步移除，避免撤回把刚还原的修改再带回来。
    state.undoStack = state.undoStack.filter((batch) => !batch.some((entry) => identifiers.includes(entry.fileId)));
    state.staleDrafts.delete(state.currentFileId);
    state.editingAnnotation = null;
    state.selection = null;
    clearSelectionPanel();
    postPreview("clear-selection");
    renderTree(); applyDrafts(); syncDirtyState();
    toast("已清空当前页面的批注，并将本页全部组件属性还原为默认。");
  }

  function clearSelectionPanel() {
    closeAnchoredPopovers();
    hideAnnotationComposer();
    state.transform = { rotation: 0, flipX: 1, flipY: 1 };
    state.effects = [];
    state.effectBase = { boxShadow: "", filter: "", backdropFilter: "" };
    els.selectedPath.textContent = "尚未选择元素";
    els.selectedPath.removeAttribute("title");
    els.selectedName.removeAttribute("title");
    els.selectedName.textContent = "选择预览中的组件";
    $("#text-fields").innerHTML = '<p class="muted">选择包含文本的元素后显示。</p>';
    $("#image-preview").removeAttribute("src");
    $("#image-preview").classList.add("hidden");
    $("#image-status").textContent = "选择本地图片作为待替换资源；发送前仅用于预览。";
    setValue("rotation", 0);
    $("#flip-x").classList.remove("pressed");
    $("#flip-y").classList.remove("pressed");
    renderEffects();
    hidePropertyCard();
  }

  function clearCurrentSelection() {
    if (!state.selection) return;
    state.selection = null;
    clearSelectionPanel();
    postPreview("clear-selection");
  }

  // ---- 属性浮动卡片：选中组件后出现在组件旁，可拖动、可关闭。 ----
  function propertyCardVisible() {
    return state.propertyCardOpen && !els.propertyCard.classList.contains("hidden");
  }

  function selectionRootRect(selection) {
    // 运行时上报的选区尺寸位于 element.rect；兼容旧结构（selection.rect）。
    const rect = selection?.element?.rect || selection?.rect;
    if (!rect || !els.frame.clientWidth) return null;
    const frame = els.frame.getBoundingClientRect();
    const scale = frame.width / els.frame.clientWidth;
    return { left: frame.left + rect.x * scale, top: frame.top + rect.y * scale, width: rect.width * scale, height: rect.height * scale };
  }

  function showPropertyCard(selection) {
    state.propertyCardOpen = true;
    state.propertyCardManual = false;
    state.propertyCardPosition = null;
    hideAnnotationComposer();
    els.propertyCard.classList.remove("hidden");
    els.propertyCard.setAttribute("aria-hidden", "false");
    placePropertyCard(selection);
  }

  function hidePropertyCard() {
    state.propertyCardOpen = false;
    state.propertyCardManual = false;
    state.propertyCardPosition = null;
    els.propertyCard.classList.add("hidden");
    els.propertyCard.setAttribute("aria-hidden", "true");
    els.propertyCard.style.removeProperty("left");
    els.propertyCard.style.removeProperty("top");
    els.propertyCard.style.removeProperty("right");
  }

  // 默认出现在组件右侧；空间不足时放左侧，再不足则回退到画布右上角。
  function placePropertyCard(selection) {
    if (state.propertyCardManual && state.propertyCardPosition) return;
    const gap = 12;
    const cardWidth = els.propertyCard.offsetWidth || 320;
    const cardHeight = els.propertyCard.offsetHeight || 420;
    const rect = selectionRootRect(selection);
    let left = window.innerWidth - cardWidth - 20;
    let top = 96;
    if (rect) {
      const right = rect.left + rect.width + gap;
      const leftSide = rect.left - cardWidth - gap;
      left = right + cardWidth <= window.innerWidth - 12 ? right : (leftSide >= 12 ? leftSide : left);
      top = rect.top - 44;
    }
    left = clamp(left, 12, Math.max(12, window.innerWidth - cardWidth - 12));
    top = clamp(top, 64, Math.max(64, window.innerHeight - Math.min(cardHeight, window.innerHeight - 76) - 12));
    els.propertyCard.style.right = "auto";
    els.propertyCard.style.left = `${Math.round(left)}px`;
    els.propertyCard.style.top = `${Math.round(top)}px`;
    state.propertyCardPosition = { left, top };
  }

  function clampPropertyCardPosition() {
    const position = state.propertyCardPosition;
    if (!position) return;
    const width = els.propertyCard.offsetWidth;
    const height = els.propertyCard.offsetHeight;
    const left = Math.max(8, Math.min(Math.max(8, window.innerWidth - width - 8), position.left));
    const top = Math.max(56, Math.min(Math.max(56, window.innerHeight - height - 8), position.top));
    state.propertyCardPosition = { left, top };
    els.propertyCard.style.right = "auto";
    els.propertyCard.style.left = `${Math.round(left)}px`;
    els.propertyCard.style.top = `${Math.round(top)}px`;
  }

  function bindPropertyCardDrag() {
    const head = els.propertyCardHead;
    let drag = null;
    head.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target.closest("button")) return;
      const rect = els.propertyCard.getBoundingClientRect();
      drag = { startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top };
      head.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });
    head.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const width = els.propertyCard.offsetWidth;
      const height = els.propertyCard.offsetHeight;
      const left = clamp(drag.left + event.clientX - drag.startX, 8, Math.max(8, window.innerWidth - width - 8));
      const top = clamp(drag.top + event.clientY - drag.startY, 56, Math.max(56, window.innerHeight - height - 8));
      els.propertyCard.style.right = "auto";
      els.propertyCard.style.left = `${Math.round(left)}px`;
      els.propertyCard.style.top = `${Math.round(top)}px`;
      state.propertyCardPosition = { left, top };
      state.propertyCardManual = true;
    });
    const endDrag = (event) => {
      if (!drag) return;
      drag = null;
      if (head.hasPointerCapture?.(event.pointerId)) head.releasePointerCapture(event.pointerId);
    };
    head.addEventListener("pointerup", endDrag);
    head.addEventListener("pointercancel", endDrag);
    window.addEventListener("resize", () => {
      if (!propertyCardVisible()) return;
      // 手动摆放后窗口缩小：把卡片重新夹回视口，避免越界。
      if (state.propertyCardManual && state.propertyCardPosition) clampPropertyCardPosition();
      else if (state.selection) placePropertyCard(state.selection);
    });
    $("#close-property-card").addEventListener("click", () => {
      hidePropertyCard();
      clearCurrentSelection();
    });
  }

  function number(value, fallback = 0) {
    const parsed = Number.parseFloat(String(value ?? "").replace(/[a-z%]+$/i, ""));
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function fontFamilyName(value) {
    return String(value || "").split(",", 1)[0].trim().replace(/^['"]|['"]$/g, "");
  }

  function fontCssValue(family) {
    return `"${String(family).replace(/["\\]/g, "\\$&")}", sans-serif`;
  }

  function mergeFontOptions(families) {
    const select = $("#font-family");
    const selectedName = fontFamilyName(select.value);
    const names = new Map();
    $$("option", select).forEach((option) => names.set(fontFamilyName(option.value).toLocaleLowerCase(), option.textContent));
    for (const family of families || []) {
      const name = String(family).trim();
      if (name) names.set(name.toLocaleLowerCase(), name);
    }
    const ordered = [...names.values()].sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" }));
    select.replaceChildren();
    const system = new Option("System UI", "system-ui, sans-serif");
    select.add(system);
    ordered.filter((name) => name !== "System UI" && name.toLocaleLowerCase() !== "system-ui").forEach((name) => select.add(new Option(name, fontCssValue(name))));
    const match = [...select.options].find((option) => fontFamilyName(option.value).toLocaleLowerCase() === selectedName.toLocaleLowerCase());
    select.value = match?.value || system.value;
  }

  async function loadSystemFonts(includeBrowserFonts = false) {
    const result = await api("/api/fonts");
    const families = [...(result.families || [])];
    if (includeBrowserFonts && window.queryLocalFonts) {
      try {
        const localFonts = await window.queryLocalFonts();
        families.push(...localFonts.map((font) => font.family).filter(Boolean));
      } catch (_error) {
        toast("未获得浏览器本机字体权限，已保留系统字体清单。", "warn");
      }
    }
    mergeFontOptions([...new Set(families)]);
  }

  function setValue(id, value) {
    const input = $(`#${id}`);
    if (!input) return;
    const option = input.tagName === "SELECT" ? [...input.options].find((item) => (
      item.value === value || (id === "font-family" && fontFamilyName(item.value).toLocaleLowerCase() === fontFamilyName(value).toLocaleLowerCase())
    )) : null;
    input.value = option ? option.value : input.tagName === "SELECT" ? input.options[0]?.value || "" : value;
  }

  function parseTransform(value) {
    if (!value || value === "none") return { rotation: 0, flipX: 1, flipY: 1 };
    const direct = value.match(/rotate\((-?[\d.]+)deg\)\s*scale\((-?[\d.]+)\s*,\s*(-?[\d.]+)\)/);
    if (direct) return { rotation: number(direct[1]), flipX: Math.sign(number(direct[2], 1)) || 1, flipY: Math.sign(number(direct[3], 1)) || 1 };
    try {
      const matrix = new DOMMatrix(value);
      const scaleX = Math.hypot(matrix.a, matrix.b) || 1;
      return {
        rotation: Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI * 100) / 100,
        flipX: 1,
        flipY: Math.sign((matrix.a * matrix.d - matrix.b * matrix.c) / scaleX) || 1,
      };
    } catch (_error) {
      return { rotation: 0, flipX: 1, flipY: 1 };
    }
  }

  function populateSelection(selection) {
    closeAnchoredPopovers();
    state.selection = selection;
    const style = selection.element.styles;
    const rect = selection.element.rect;
    els.selectedPath.textContent = selection.path || selection.fingerprint.selector;
    els.selectedName.textContent = selection.element.name;
    els.selectedPath.title = els.selectedPath.textContent;
    els.selectedName.title = selection.element.name;
    setValue("position-x", rect.x); setValue("position-y", rect.y);
    setValue("width", number(style.width, rect.width)); setValue("height", number(style.height, rect.height));
    // 宽高联动基准：把本次实际宽高记入各自输入框的上一次值；联动比例始终取另一侧的实时显示值。
    const widthValue = number(style.width, rect.width);
    const heightValue = number(style.height, rect.height);
    $("#width").dataset.last = String(widthValue);
    $("#height").dataset.last = String(heightValue);
    // 联动比例基准：选中元素时记录一次真实宽高比，后续每次同步都从该比例推导，
    // 避免按“上一次取整后的宽高对”逐键推导导致取整误差累积（非 1:1 比例漂移）。
    state.sizeRatio = heightValue > 0 ? widthValue / heightValue : 0;
    updateSizeRatio();
    const transformOperation = draftFor(selection.fileId, false)?.operations.find((item) => item.property === "transform" && fingerprintKey(item.fingerprint) === fingerprintKey(selection.fingerprint));
    state.transform = parseTransform(transformOperation?.value || style.transform);
    setValue("rotation", state.transform.rotation);
    $("#flip-x").classList.toggle("pressed", state.transform.flipX < 0);
    $("#flip-y").classList.toggle("pressed", state.transform.flipY < 0);
    setValue("opacity", Math.round(number(style.opacity, 1) * 100));
    setValue("radius-tl", number(style.borderTopLeftRadius)); setValue("radius-tr", number(style.borderTopRightRadius));
    setValue("radius-bl", number(style.borderBottomLeftRadius)); setValue("radius-br", number(style.borderBottomRightRadius));
    setValue("radius-all", number(style.borderTopLeftRadius)); setValue("font-family", style.fontFamily);
    setValue("font-weight", style.fontWeight); setValue("font-size", number(style.fontSize));
    setValue("line-height", style.lineHeight === "normal" ? 1.2 : number(style.lineHeight) / Math.max(1, number(style.fontSize)));
    setValue("letter-spacing", style.letterSpacing === "normal" ? 0 : number(style.letterSpacing));
    setValue("border-width", number(style.borderWidth)); setValue("border-style", style.borderStyle);
    setValue("flex-direction", style.flexDirection); setValue("justify-content", style.justifyContent); setValue("align-items", style.alignItems); setValue("gap", number(style.gap));
    $("#layout-context").classList.toggle("hidden", !["flex", "grid"].includes(style.display));
    $$(".alignment button").forEach((button) => button.classList.toggle("active", button.dataset.align === style.textAlign));
    updateColorButtons(style);
    setValue("fill-opacity", Math.round(parseColor(style.backgroundColor).a * 100));
    const parsedEffects = parseEffects(style);
    state.effects = parsedEffects.items;
    state.effectBase = parsedEffects.base;
    renderEffects();
    renderTextFields(selection.element.textFields || []);
    const imageOperation = draftFor(selection.fileId, false)?.operations.find((item) => item.type === "image-replace" && fingerprintKey(item.fingerprint) === fingerprintKey(selection.fingerprint));
    $("#image-preview").classList.toggle("hidden", !imageOperation);
    if (imageOperation) $("#image-preview").src = imageOperation.previewUrl;
    else $("#image-preview").removeAttribute("src");
    $("#image-status").textContent = selection.element.tag === "img" ? (imageOperation ? `待替换：${imageOperation.name}` : `当前图片：${selection.element.imageSource || "未设置"}`) : "当前元素不是图片；选择图片元素后可替换。";
    updateEditingLock();
  }

  function updateColorButtons(styles) {
    $$("[data-color-property]").forEach((button) => {
      const property = button.dataset.colorProperty;
      const key = property.replace(/-([a-z])/g, (_match, char) => char.toUpperCase());
      const color = styles[key] || (property === "background-color" ? styles.backgroundColor : "#ffffff");
      button.dataset.color = color;
      $("span", button).style.background = color;
      $("em", button).textContent = color;
    });
  }

  function renderTextFields(fields) {
    const root = $("#text-fields");
    root.replaceChildren();
    if (!fields.length) {
      root.innerHTML = '<p class="muted">当前元素不包含可编辑文本。</p>';
      return;
    }
    fields.forEach((field, index) => {
      const label = document.createElement("label");
      label.textContent = `文本 ${index + 1}`;
      const input = document.createElement("textarea");
      input.rows = 2;
      input.value = field.value;
      // 文本字段在失焦时提交一次（一次聚焦编辑 = 一条草稿 + 一个撤销步），并进入撤回历史：
      // 恢复上一次文本操作，或删除操作回到原始文本。
      input.addEventListener("blur", () => {
        if (!state.selection) return;
        const key = `text:${fingerprintKey(state.selection.fingerprint)}:${field.index}`;
        const draft = draftFor(state.selection.fileId);
        const existing = draft?.operations.find((item) => item._key === key) || null;
        if (!existing || existing.value !== input.value) {
          pushUndoEntry({ fileId: state.selection.fileId, key, fingerprint: state.selection.fingerprint, prevOperation: existing ? { ...existing } : null });
        }
        upsertOperation(state.selection.fileId, { type: "text", fingerprint: state.selection.fingerprint, index: field.index, value: input.value, original: field.value }, key);
      });
      label.append(input);
      root.append(label);
    });
  }

  function styleOperation(property, value) {
    if (!state.selection) return;
    if (!requireEditable(state.selection.fileId)) return;
    const key = `style:${fingerprintKey(state.selection.fingerprint)}:${property}`;
    const next = String(value);
    const draft = draftFor(state.selection.fileId);
    const existing = draft?.operations.find((item) => item._key === key) || null;
    // 撤回历史：仅在实际改变值时记录，前一个有效操作（含样式与图片替换）作为撤销目标（null 表示原本未设置，撤销时删除操作）。
    // 输入框的会话级撤销由 applyFieldChange 统一记录，这里用 suppressUndoRecord 避免重复记录。
    if (!state.suppressUndoRecord && (!existing || existing.value !== next)) {
      pushUndoEntry({ fileId: state.selection.fileId, key, fingerprint: state.selection.fingerprint, prevOperation: existing ? { ...existing } : null });
    }
    upsertOperation(state.selection.fileId, { type: "style", fingerprint: state.selection.fingerprint, property, value: next, priority: "important" }, key);
    // 边框可见性：元素没有可见边框（border-style 为 none/hidden）时，单独设置 border-width 或 border-color 不会渲染。
    // 此时自动补 border-style: solid，让边框修改立即在画布可见；颜色调整且宽度仍为 0 时补 1px。
    if ((property === "border-width" && parseFloat(next) > 0) || property === "border-color") ensureBorderVisible(property);
  }

  function effectiveBorderStyle() {
    if (!state.selection) return "none";
    const key = `style:${fingerprintKey(state.selection.fingerprint)}:border-style`;
    const operation = draftFor(state.selection.fileId, false)?.operations.find((item) => item._key === key);
    return String(operation?.value || state.selection.element?.styles?.borderStyle || "none");
  }

  function effectiveBorderWidth() {
    if (!state.selection) return 0;
    const key = `style:${fingerprintKey(state.selection.fingerprint)}:border-width`;
    const operation = draftFor(state.selection.fileId, false)?.operations.find((item) => item._key === key);
    const parsed = parseFloat(String(operation?.value ?? state.selection.element?.styles?.borderWidth ?? "0"));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function isBorderInvisible() {
    const style = effectiveBorderStyle();
    return style === "none" || style === "hidden";
  }

  function ensureBorderVisible(triggerProperty) {
    if (!isBorderInvisible()) return;
    styleOperation("border-style", "solid");
    if (triggerProperty === "border-color" && effectiveBorderWidth() <= 0) {
      setValue("border-width", "1");
      styleOperation("border-width", "1px");
    }
  }

  function pushUndoEntry(entry) {
    // 同一次用户手势（同一事件处理器内）的所有样式修改自动归为一个撤销批次：
    // 宽高联动、四角圆角、阴影+滤镜等多属性操作一次点击即可整体撤回。
    if (!state.pendingUndoBatch) {
      state.pendingUndoBatch = [];
      queueMicrotask(() => {
        const batch = state.pendingUndoBatch;
        state.pendingUndoBatch = null;
        if (!batch?.length) return;
        state.undoStack.push(batch);
        updateUndoButton();
      });
    }
    state.pendingUndoBatch.push(entry);
  }

  const fieldSessions = new WeakMap();

  function fieldSession(input) {
    let session = fieldSessions.get(input);
    if (!session) {
      session = { recorded: new Set() };
      fieldSessions.set(input, session);
    }
    return session;
  }

  function endFieldSession(input) {
    fieldSessions.delete(input);
  }

  // 输入框变更：实时应用到画布（逐键、键盘上下键、上下按钮均即时同步），
  // 同时保证同一次聚焦会话内每个样式键只记录一次撤销目标（会话开始时状态），
  // 连续微调合并为一个撤销步，撤销时整体回到本会话开始前的状态。
  function applyFieldChange(input, keys, apply) {
    if (!state.selection) { apply(); return; }
    const session = fieldSession(input);
    const draft = draftFor(state.selection.fileId);
    for (const key of keys) {
      if (session.recorded.has(key)) continue;
      session.recorded.add(key);
      const existing = draft?.operations.find((item) => item._key === key) || null;
      pushUndoEntry({ fileId: state.selection.fileId, key, fingerprint: state.selection.fingerprint, prevOperation: existing ? { ...existing } : null });
    }
    state.suppressUndoRecord = true;
    try { apply(); } finally { state.suppressUndoRecord = false; }
  }

  function fieldStyleKeys(property) {
    if (!state.selection) return [];
    const prefix = `style:${fingerprintKey(state.selection.fingerprint)}:`;
    return [`${prefix}${property}`];
  }

  function dropUndoForFileIds(fileIds) {
    const blocked = fileIds instanceof Set ? fileIds : new Set(fileIds);
    if (!blocked.size) return;
    state.undoStack = state.undoStack.filter((batch) => !batch.some((entry) => blocked.has(entry.fileId)));
    updateUndoButton();
  }

  function flushActiveInput() {
    // 触发撤销/发送/清空前结束输入框聚焦会话（blur 会触发结束会话与文本字段提交），
    // 并等待其撤销批次入栈，保证“正在编辑”的输入成为被撤回的最近一步。
    const active = document.activeElement;
    if (active && active !== document.body && typeof active.blur === "function") active.blur();
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  async function undoLast() {
    closeAnchoredPopovers();
    // 先提交输入框中尚未失焦的修改（其撤销批次在微任务中入栈），等待一次宏任务后再弹栈，
    // 保证“刚输入但未移开”的修改成为被撤回的最近一步。
    await flushActiveInput();
    const batch = state.undoStack.pop();
    updateUndoButton();
    if (!batch) return;
    let restored = false;
    let needsRefresh = false;
    for (const entry of batch) {
      if (!requireEditable(entry.fileId)) continue;
      const draft = draftFor(entry.fileId, false);
      if (!draft) continue;
      const index = draft.operations.findIndex((item) => item._key === entry.key);
      if (entry.prevOperation === null) {
        // 撤销前该属性/资源从未设置过：删除操作，预览回退到原始 HTML 状态。
        if (index >= 0) draft.operations.splice(index, 1);
      } else {
        const operation = { ...entry.prevOperation };
        if (index >= 0) draft.operations[index] = operation; else draft.operations.push(operation);
      }
      restored = true;
      // 撤回的属性属于当前文件或当前选中的元素（含嵌套 iframe 内的元素）时，请求预览重发选区，
      // 让侧边栏输入整体回到撤回后的状态。
      const matchesSelection = Boolean(state.selection && fingerprintKey(entry.fingerprint) === fingerprintKey(state.selection.fingerprint));
      if (entry.fileId === state.currentFileId || matchesSelection) needsRefresh = true;
    }
    if (!restored) return;
    renderTree(); applyDrafts(); syncDirtyState();
    if (needsRefresh) postPreview("refresh-selection");
    updateUndoButton();
    toast("已撤销上一步操作。");
  }

  function updateUndoButton() {
    const button = $("#undo-changes");
    if (!button) return;
    const locked = isFileLocked(state.currentFileId);
    button.disabled = locked || !state.undoStack.length;
    button.dataset.tooltip = state.undoStack.length
      ? `撤销上一步修改（可撤销 ${state.undoStack.length} 步）`
      : "暂无可以撤销的修改";
  }

  function formatRatio(width, height) {
    const w = Math.round(number(width));
    const h = Math.round(number(height));
    if (w <= 0 || h <= 0) return "—";
    let a = w;
    let b = h;
    while (b) { const remainder = a % b; a = b; b = remainder; }
    return `${w / a}:${h / a}`;
  }

  function updateSizeRatio() {
    const ratio = $("#size-ratio");
    if (!ratio) return;
    const text = formatRatio($("#width").value, $("#height").value);
    ratio.textContent = text;
    ratio.dataset.tooltip = `当前宽高比 ${text}`;
  }

  function applyLinkedSize(input) {
    // 布局模块宽高联动：链接开启时，按选中元素时记录的真实宽高比同步另一侧，保持元素宽高比不变。
    const isWidth = input.id === "width";
    const other = isWidth ? $("#height") : $("#width");
    const linked = $("#link-size").getAttribute("aria-pressed") === "true";
    const next = number(input.value);
    // 比例基准取选中元素时记录的固定宽高比（非 1:1 比例也不漂移）：
    // 修改宽度 → 高度 = 宽度 ÷ 比例；修改高度 → 宽度 = 高度 × 比例。
    if (linked && next > 0 && state.sizeRatio > 0) {
      const synced = Math.max(1, Math.round(isWidth ? next / state.sizeRatio : next * state.sizeRatio));
      setValue(other.id, synced);
      other.dataset.last = String(synced);
      styleOperation(other.dataset.css, `${synced}px`);
    }
    styleOperation(input.dataset.css, `${input.value}px`);
    input.dataset.last = input.value;
    updateSizeRatio();
  }

  function bindPropertyInputs() {
    $$('[data-css]').forEach((input) => {
      const apply = () => {
        if (!state.selection) return;
        let value = input.value;
        if (["position-x", "position-y"].includes(input.id)) {
          const axis = input.id === "position-x" ? "x" : "y";
          const offsetProperty = input.dataset.css;
          const position = state.selection.element.styles.position;
          const delta = number(input.value) - state.selection.element.rect[axis];
          // X/Y 展示的是视口坐标，写回时必须把坐标差量叠加到元素原有偏移，不能把绝对坐标直接当作 left/top。
          if (position === "static") styleOperation("position", "relative");
          value = `${number(state.selection.element.styles[offsetProperty]) + delta}px`;
          styleOperation(offsetProperty, value);
          return;
        }
        if (input.id === "width" || input.id === "height") {
          applyLinkedSize(input);
          return;
        }
        // 四角联动在同一监听器内应用，保证一次修改只有一个撤销批次。
        if (input.closest(".corner-grid") && $("#link-radius").getAttribute("aria-pressed") === "true") {
          ["radius-tl", "radius-tr", "radius-bl", "radius-br"].forEach((id) => { if (id !== input.id) setValue(id, input.value); });
          ["border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius"].forEach((property) => styleOperation(property, `${input.value}px`));
          return;
        }
        if (input.type === "number") {
          if (input.id === "opacity") value = String(number(value) / 100);
          else if (input.id === "line-height") value = String(value);
          else value = `${value}px`;
        }
        styleOperation(input.dataset.css, value);
      };
      const keys = () => {
        if (!state.selection) return [];
        const prefix = `style:${fingerprintKey(state.selection.fingerprint)}:`;
        const primary = `${prefix}${input.dataset.css}`;
        if (input.closest(".corner-grid") && $("#link-radius").getAttribute("aria-pressed") === "true") return radiusKeys();
        // 宽高联动时同一手势会同步修改两个属性，两个键都纳入本会话撤销目标。
        if ((input.id === "width" || input.id === "height") && $("#link-size")?.getAttribute("aria-pressed") === "true") {
          return [primary, `${prefix}${input.id === "width" ? "height" : "width"}`];
        }
        // 静态定位元素调整 X/Y 时会顺带写入 position:relative，一并纳入。
        if (["position-x", "position-y"].includes(input.id) && state.selection.element.styles.position === "static") {
          return [primary, `${prefix}position`];
        }
        // 无可见边框时调整粗细会自动补 border-style: solid，一并纳入本会话撤销目标。
        if (input.id === "border-width" && isBorderInvisible()) return [primary, `${prefix}border-style`];
        return [primary];
      };
      // 输入框每次变更实时同步画布（逐键、键盘上下键、上下按钮）；同一聚焦会话内只记录一次撤销目标；
      // 下拉选择保持“选择即提交”（单次操作单次记录）。
      if (input.tagName === "SELECT") {
        input.addEventListener("change", apply);
      } else {
        input.addEventListener("input", () => applyFieldChange(input, keys(), apply));
        input.addEventListener("blur", () => endFieldSession(input));
        input.addEventListener("keydown", (event) => { if (event.key === "Enter") input.blur(); });
      }
    });
    const radiusApply = () => {
      ["border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius"].forEach((property) => styleOperation(property, `${radius.value}px`));
      ["radius-tl", "radius-tr", "radius-bl", "radius-br"].forEach((id) => setValue(id, radius.value));
    };
    const radiusKeys = () => [
      ...fieldStyleKeys("border-top-left-radius"),
      ...fieldStyleKeys("border-top-right-radius"),
      ...fieldStyleKeys("border-bottom-left-radius"),
      ...fieldStyleKeys("border-bottom-right-radius"),
    ];
    const radius = $("#radius-all");
    radius.addEventListener("input", () => applyFieldChange(radius, radiusKeys(), radiusApply));
    radius.addEventListener("blur", () => endFieldSession(radius));
    $("#link-radius").addEventListener("click", (event) => {
      const active = event.currentTarget.getAttribute("aria-pressed") !== "true";
      event.currentTarget.setAttribute("aria-pressed", String(active));
      event.currentTarget.classList.toggle("pressed", active);
    });
    $("#link-size").addEventListener("click", (event) => {
      const active = event.currentTarget.getAttribute("aria-pressed") !== "true";
      event.currentTarget.setAttribute("aria-pressed", String(active));
      event.currentTarget.classList.toggle("pressed", active);
      if (active) {
        // 开启联动时以当前显示宽高为新的比例基准（用户手动调整过另一侧后重新对齐）。
        const shownHeight = number($("#height").value);
        const shownWidth = number($("#width").value);
        state.sizeRatio = shownHeight > 0 ? shownWidth / shownHeight : 0;
      }
    });
    $$(".alignment button").forEach((button) => button.addEventListener("click", () => {
      $$(".alignment button").forEach((item) => item.classList.toggle("active", item === button));
      styleOperation("text-align", button.dataset.align);
    }));
    const applyTransform = () => styleOperation("transform", `rotate(${state.transform.rotation}deg) scale(${state.transform.flipX}, ${state.transform.flipY})`);
    const rotation = $("#rotation");
    rotation.addEventListener("input", () => applyFieldChange(rotation, fieldStyleKeys("transform"), () => {
      state.transform.rotation = number(rotation.value);
      applyTransform();
    }));
    rotation.addEventListener("blur", () => endFieldSession(rotation));
    $("#rotate-90").addEventListener("click", () => { state.transform.rotation = (state.transform.rotation + 90) % 360; setValue("rotation", state.transform.rotation); applyTransform(); });
    $("#flip-x").addEventListener("click", () => { state.transform.flipX *= -1; $("#flip-x").classList.toggle("pressed", state.transform.flipX < 0); applyTransform(); });
    $("#flip-y").addEventListener("click", () => { state.transform.flipY *= -1; $("#flip-y").classList.toggle("pressed", state.transform.flipY < 0); applyTransform(); });
    const fillOpacity = $("#fill-opacity");
    fillOpacity.addEventListener("input", () => applyFieldChange(fillOpacity, fieldStyleKeys("background-color"), () => {
      const color = $('[data-color-property="background-color"]').dataset.color || "rgb(255,255,255)";
      const rgb = parseColor(color);
      styleOperation("background-color", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${number(fillOpacity.value) / 100})`);
    }));
    fillOpacity.addEventListener("blur", () => endFieldSession(fillOpacity));
  }

  function setZoom(value, anchor) {
    const previous = state.zoom / 100;
    const next = Math.max(25, Math.min(200, Math.round(value))) / 100;
    let scrollAdjustment = null;
    if (anchor) {
      const rect = els.shell.getBoundingClientRect();
      const offsetX = Math.max(0, Math.min(rect.width, anchor.x - rect.left));
      const offsetY = Math.max(0, Math.min(rect.height, anchor.y - rect.top));
      if (next > 1) {
        const sourceScale = previous > 1 ? previous : 1;
        state.pan.x = offsetX - (offsetX - state.pan.x) * next / sourceScale;
        state.pan.y = offsetY - (offsetY - state.pan.y) * next / sourceScale;
      } else if (previous <= 1) {
        scrollAdjustment = {
          deltaX: offsetX * (1 / previous - 1 / next),
          deltaY: offsetY * (1 / previous - 1 / next),
        };
      }
    }
    state.zoom = Math.round(next * 100);
    updateZoom();
    if (scrollAdjustment) requestAnimationFrame(() => postPreview("scroll-page", scrollAdjustment));
  }

  function clampPan() {
    if (state.zoom <= 100) {
      state.pan = { x: 0, y: 0 };
      return;
    }
    const scale = state.zoom / 100;
    state.pan.x = Math.max(els.shell.clientWidth * (1 - scale), Math.min(0, state.pan.x));
    state.pan.y = Math.max(els.shell.clientHeight * (1 - scale), Math.min(0, state.pan.y));
  }

  function canPanPreview() {
    if (state.zoom > 100) return true;
    const metrics = state.previewMetrics;
    return Boolean(metrics && (metrics.contentWidth > els.frame.offsetWidth + 1 || metrics.contentHeight > els.frame.offsetHeight + 1));
  }

  function updateZoom(persist = true) {
    const scale = state.zoom / 100;
    clampPan();
    els.zoomValue.textContent = `${state.zoom}%`;
    els.shell.style.removeProperty("transform");
    // 外框始终固定；缩小时扩展逻辑视口，放大时让内部层可在外框内二维平移。
    els.frame.style.width = scale <= 1 ? `${100 / scale}%` : "100%";
    els.frame.style.height = scale <= 1 ? `${100 / scale}%` : "100%";
    els.frame.style.transform = scale <= 1
      ? `scale(${scale})`
      : `translate(${state.pan.x}px, ${state.pan.y}px) scale(${scale})`;
    els.viewport.classList.toggle("can-pan", canPanPreview());
    if (persist) persistPreferences();
  }

  function resizePreviewShell() {
    // 红框区域本身就是浏览器视口，外框始终占满可用区域。
    els.shell.style.removeProperty("width");
    els.shell.style.removeProperty("height");
    updateZoom(false);
  }

  function bindCanvas() {
    $("#zoom-out").addEventListener("click", () => setZoom(state.zoom - 10));
    $("#zoom-in").addEventListener("click", () => setZoom(state.zoom + 10));
    // 点击缩放百分比即复原到 100%；原独立复原按钮与精确输入功能已移除。
    els.zoomValue.addEventListener("click", () => setZoom(100));
    els.viewport.addEventListener("wheel", (event) => {
      event.preventDefault();
      if (event.ctrlKey) {
        setZoom(state.zoom + (event.deltaY < 0 ? 5 : -5), { x: event.clientX, y: event.clientY });
      } else {
        postPreview("scroll-page", { deltaX: event.deltaX, deltaY: event.deltaY });
      }
    }, { passive: false });
    els.viewport.addEventListener("click", (event) => {
      if (!state.selectMode || !state.selection || event.target.closest("#preview-shell")) return;
      clearCurrentSelection();
    });
    let panning = false; let last = null;
    els.viewport.addEventListener("mousedown", (event) => {
      if (event.button !== 1 || !canPanPreview()) return;
      event.preventDefault(); panning = true; last = { x: event.clientX, y: event.clientY }; els.viewport.classList.add("panning");
    });
    window.addEventListener("mousemove", (event) => {
      if (!panning) return;
      if (state.zoom > 100) {
        state.pan.x += event.clientX - last.x;
        state.pan.y += event.clientY - last.y;
      } else {
        postPreview("scroll-page", { deltaX: last.x - event.clientX, deltaY: last.y - event.clientY });
      }
      last = { x: event.clientX, y: event.clientY };
      updateZoom(false);
    });
    window.addEventListener("mouseup", (event) => { if (event.button === 1) { panning = false; els.viewport.classList.remove("panning"); } });
    els.viewport.addEventListener("auxclick", (event) => { if (event.button === 1) event.preventDefault(); });
  }

  function previewPointToPage(point) {
    const rect = els.frame.getBoundingClientRect();
    const scaleX = rect.width / Math.max(1, els.frame.offsetWidth);
    const scaleY = rect.height / Math.max(1, els.frame.offsetHeight);
    return { x: rect.left + point.x * scaleX, y: rect.top + point.y * scaleY };
  }

  function parseColor(value) {
    const canvas = parseColor.canvas ||= document.createElement("canvas");
    const context = canvas.getContext("2d");
    context.fillStyle = "#000000"; context.fillStyle = value || "#000000";
    const normalized = context.fillStyle;
    if (normalized.startsWith("#")) {
      const hex = normalized.slice(1); const full = hex.length === 3 ? [...hex].map((char) => char + char).join("") : hex.slice(0, 6);
      return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16), a: hex.length >= 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1 };
    }
    const values = normalized.match(/[\d.]+/g)?.map(Number) || [0, 0, 0];
    return { r: values[0], g: values[1], b: values[2], a: values[3] ?? 1 };
  }

  function rgbToHsv({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b); const min = Math.min(r, g, b); const delta = max - min;
    let h = 0;
    if (delta) h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    return { h: (h * 60 + 360) % 360, s: max ? delta / max * 100 : 0, v: max * 100 };
  }

  function hsvToRgb(h, s, v) {
    s /= 100; v /= 100; const c = v * s; const x = c * (1 - Math.abs((h / 60) % 2 - 1)); const m = v - c;
    const parts = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return { r: Math.round((parts[0] + m) * 255), g: Math.round((parts[1] + m) * 255), b: Math.round((parts[2] + m) * 255) };
  }

  function rgbHex({ r, g, b }) { return `#${[r, g, b].map((item) => Math.max(0, Math.min(255, item)).toString(16).padStart(2, "0")).join("")}`; }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, number(value, minimum)));
  }

  function closeAnchoredPopovers() {
    rollbackColor();
    [$("#color-dialog"), $("#effect-dialog")].forEach((dialog) => { if (dialog?.open) dialog.close(); });
    state.colorTarget = null;
    state.activeEffectId = null;
    state.effectDraft = null;
  }

  function showAnchored(dialog, anchor) {
    if (dialog.open) dialog.close();
    dialog.show();
    requestAnimationFrame(() => {
      const anchorRect = anchor.getBoundingClientRect();
      const popupRect = dialog.getBoundingClientRect();
      const gap = 8;
      const candidates = [
        { left: anchorRect.right + gap, top: anchorRect.top },
        { left: anchorRect.left - popupRect.width - gap, top: anchorRect.top },
        { left: anchorRect.left, top: anchorRect.bottom + gap },
        { left: anchorRect.left, top: anchorRect.top - popupRect.height - gap },
      ];
      const position = candidates.find((item) => item.left >= gap && item.top >= gap && item.left + popupRect.width <= innerWidth - gap && item.top + popupRect.height <= innerHeight - gap) || candidates[1];
      dialog.style.left = `${Math.max(gap, Math.min(innerWidth - popupRect.width - gap, position.left))}px`;
      dialog.style.top = `${Math.max(gap, Math.min(innerHeight - popupRect.height - gap, position.top))}px`;
    });
  }

  function updateColorField(button, value) {
    button.dataset.color = value;
    $("span", button).style.background = value;
    $("em", button).textContent = value;
  }

  function renderColorDialog(preview = true) {
    const rgb = hsvToRgb(state.color.h, state.color.s, state.color.v);
    const hex = rgbHex(rgb);
    $("#color-r").value = rgb.r; $("#color-g").value = rgb.g; $("#color-b").value = rgb.b;
    $("#color-h").value = Math.round(state.color.h); $("#color-s").value = Math.round(state.color.s); $("#color-v").value = Math.round(state.color.v);
    $("#color-hex").value = hex; $("#color-preview").style.background = hex; $("#color-hue").value = state.color.h;
    $("#color-sv").style.backgroundColor = `hsl(${state.color.h} 100% 50%)`;
    $("#color-sv-handle").style.left = `${state.color.s}%`;
    $("#color-sv-handle").style.top = `${100 - state.color.v}%`;
    if (preview) applyColor();
  }

  function setColorDialog(color, preview = true) {
    state.color = rgbToHsv(parseColor(color));
    renderColorDialog(preview);
  }

  function openColor(button) {
    // 同步结束旧会话，避免延迟 close 事件回滚新打开的颜色。
    rollbackColor();
    const property = button.dataset.colorProperty;
    const key = property && state.selection ? `style:${fingerprintKey(state.selection.fingerprint)}:${property}` : null;
    const draft = key ? draftFor(state.selection.fileId, false) : null;
    const operation = key ? draft?.operations.find((item) => item._key === key) : null;
    // 边框颜色选择会自动补 border-style/border-width，取消时需一并回滚到打开对话框前的状态。
    const borderAutoKeys = [];
    if (property === "border-color" && state.selection) {
      const prefix = `style:${fingerprintKey(state.selection.fingerprint)}:`;
      for (const borderProperty of ["border-style", "border-width"]) {
        const autoKey = `${prefix}${borderProperty}`;
        const autoOperation = draftFor(state.selection.fileId, false)?.operations.find((item) => item._key === autoKey) || null;
        borderAutoKeys.push({ key: autoKey, operation: autoOperation ? { ...autoOperation } : null });
      }
    }
    state.colorSession = {
      button,
      color: button.dataset.color || "#ffffff",
      effectColor: state.effectDraft?.color,
      fileId: state.selection?.fileId,
      key,
      operation: operation ? { ...operation } : null,
      borderAutoKeys,
      fingerprint: state.selection?.fingerprint,
      previewed: false,
    };
    state.colorTarget = button;
    setColorDialog(button.dataset.color || "#ffffff", false);
    showAnchored($("#color-dialog"), button);
  }

  function applyColor() {
    if (!state.colorTarget || !state.colorSession) return;
    state.colorSession.previewed = true;
    const value = rgbHex(hsvToRgb(state.color.h, state.color.s, state.color.v));
    updateColorField(state.colorTarget, value);
    if (state.colorTarget.id === "shadow-color") {
      if (state.effectDraft) state.effectDraft.color = value;
    } else {
      // 调色只是可取消的预览；应用时才写入一批撤回记录。
      const previous = state.suppressUndoRecord;
      state.suppressUndoRecord = true;
      try { styleOperation(state.colorTarget.dataset.colorProperty, value); }
      finally { state.suppressUndoRecord = previous; }
    }
  }

  function rollbackColor() {
    const session = state.colorSession;
    if (!session) return;
    state.colorSession = null;
    state.colorTarget = null;
    updateColorField(session.button, session.color);
    if (session.button.id === "shadow-color") {
      if (state.effectDraft) state.effectDraft.color = session.effectColor;
      return;
    }
    const draft = draftFor(session.fileId, false);
    if (!draft || !session.key) return;
    const index = draft.operations.findIndex((item) => item._key === session.key);
    if (session.operation) {
      if (index >= 0) draft.operations[index] = session.operation;
      else draft.operations.push(session.operation);
    } else if (index >= 0) {
      draft.operations.splice(index, 1);
    }
    // 回滚本次颜色会话自动补充的 border-style/border-width。
    for (const auto of session.borderAutoKeys || []) {
      const property = auto.key.endsWith(":border-width") ? "border-width" : "border-style";
      const original = auto.operation?.value ?? state.selection?.element.styles[property === "border-width" ? "borderWidth" : "borderStyle"];
      if (original != null) setValue(property, property === "border-width" ? number(original) : original);
    }
    for (const auto of session.borderAutoKeys || []) {
      const autoIndex = draft.operations.findIndex((item) => item._key === auto.key);
      if (auto.operation) {
        if (autoIndex >= 0) draft.operations[autoIndex] = auto.operation;
        else draft.operations.push(auto.operation);
      } else if (autoIndex >= 0) {
        draft.operations.splice(autoIndex, 1);
      }
    }
    renderTree();
    applyDrafts();
    syncDirtyState();
  }

  function commitColor(event) {
    event.preventDefault();
    const session = state.colorSession;
    if (!session) return;
    const value = session.button.dataset.color;
    const before = parseColor(session.color), after = parseColor(value);
    const unchanged = !session.previewed || ["r", "g", "b", "a"].every((key) => before[key] === after[key]);
    if (unchanged) rollbackColor();
    else {
      if (session.key) {
        const draft = draftFor(session.fileId, false);
        const snapshots = [{ key: session.key, operation: session.operation }, ...session.borderAutoKeys];
        for (const snapshot of snapshots) {
          const current = draft?.operations.find((item) => item._key === snapshot.key);
          if ((current?.value ?? null) !== (snapshot.operation?.value ?? null)) {
            pushUndoEntry({ fileId: session.fileId, key: snapshot.key, fingerprint: session.fingerprint, prevOperation: snapshot.operation });
          }
        }
      }
      state.colorSession = null;
      state.colorTarget = null;
    }
    $("#color-dialog").close("apply");
  }

  function bindColors() {
    // 取消按钮提交时立即回滚，不等待异步 close，避免随后应用效果读取预览色。
    $("#color-dialog form").addEventListener("submit", (event) => {
      if (event.submitter?.id !== "apply-color") rollbackColor();
    });
    $("#color-dialog").addEventListener("close", () => { if (!$("#color-dialog").open) rollbackColor(); });
    $("#color-dialog").addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); rollbackColor(); $("#color-dialog").close("cancel"); }
    });
    [...$$("[data-color-property]"), $("#shadow-color")].forEach((button) => button.addEventListener("click", () => openColor(button)));
    let draggingSv = false;
    const updateSv = (event) => {
      const rect = $("#color-sv").getBoundingClientRect();
      state.color.s = clamp((event.clientX - rect.left) / rect.width * 100, 0, 100);
      state.color.v = clamp(100 - (event.clientY - rect.top) / rect.height * 100, 0, 100);
      renderColorDialog();
    };
    const endSvDrag = (event) => {
      draggingSv = false;
      if ($("#color-sv").hasPointerCapture(event.pointerId)) $("#color-sv").releasePointerCapture(event.pointerId);
    };
    $("#color-sv").addEventListener("pointerdown", (event) => {
      event.preventDefault();
      draggingSv = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      updateSv(event);
    });
    $("#color-sv").addEventListener("pointermove", (event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      event.preventDefault();
      updateSv(event);
    });
    $("#color-sv").addEventListener("pointerup", endSvDrag);
    $("#color-sv").addEventListener("pointercancel", endSvDrag);
    document.addEventListener("selectstart", (event) => { if (draggingSv) event.preventDefault(); }, true);
    $("#color-sv").addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "ArrowLeft") state.color.s = clamp(state.color.s - 1, 0, 100);
      if (event.key === "ArrowRight") state.color.s = clamp(state.color.s + 1, 0, 100);
      if (event.key === "ArrowUp") state.color.v = clamp(state.color.v + 1, 0, 100);
      if (event.key === "ArrowDown") state.color.v = clamp(state.color.v - 1, 0, 100);
      renderColorDialog();
    });
    $("#color-hue").addEventListener("input", (event) => { state.color.h = clamp(event.target.value, 0, 360); renderColorDialog(); });
    ["color-r", "color-g", "color-b"].forEach((id) => $(`#${id}`).addEventListener("input", () => {
      state.color = rgbToHsv({ r: clamp($("#color-r").value, 0, 255), g: clamp($("#color-g").value, 0, 255), b: clamp($("#color-b").value, 0, 255) });
      renderColorDialog();
    }));
    ["color-h", "color-s", "color-v"].forEach((id) => $(`#${id}`).addEventListener("input", () => {
      state.color = { h: clamp($("#color-h").value, 0, 360), s: clamp($("#color-s").value, 0, 100), v: clamp($("#color-v").value, 0, 100) };
      renderColorDialog();
    }));
    $("#color-hex").addEventListener("input", (event) => {
      if (/^#[0-9a-f]{6}$/i.test(event.target.value)) setColorDialog(event.target.value);
    });
    $("#apply-color").addEventListener("click", commitColor);
    $("#native-color-fallback").addEventListener("input", (event) => setColorDialog(event.target.value));
    $("#eyedropper").addEventListener("click", async () => {
      if (!window.EyeDropper) {
        const fallback = $("#native-color-fallback");
        fallback.value = rgbHex(hsvToRgb(state.color.h, state.color.s, state.color.v));
        fallback.click();
        return;
      }
      try { const result = await new EyeDropper().open(); setColorDialog(result.sRGBHex); } catch (_error) { /* 用户取消取色，不改变当前值。 */ }
    });
  }

  const effectLabels = { drop: "外部投影", inset: "内部投影", layer: "图层模糊", backdrop: "背景模糊" };

  function effectDefaults(type = "drop") {
    return { id: crypto.randomUUID(), type, x: 0, y: 4, blur: 8, spread: 0, color: "rgba(15, 23, 42, .25)" };
  }

  function splitCssList(value) {
    const items = [];
    let depth = 0; let start = 0;
    [...String(value || "")].forEach((character, index) => {
      if (character === "(") depth += 1;
      if (character === ")") depth = Math.max(0, depth - 1);
      if (character === "," && depth === 0) { items.push(value.slice(start, index).trim()); start = index + 1; }
    });
    items.push(String(value || "").slice(start).trim());
    return items.filter(Boolean);
  }

  function parseEffects(styles) {
    const items = [];
    const unparsedShadows = [];
    if (styles.boxShadow && styles.boxShadow !== "none") {
      splitCssList(styles.boxShadow).forEach((shadow) => {
        const color = shadow.match(/rgba?\([^)]+\)|#[\da-f]{3,8}/i)?.[0] || "rgba(15, 23, 42, .25)";
        const lengths = shadow.replace(color, "").match(/-?[\d.]+px/g)?.map(number) || [];
        if (lengths.length < 3) { unparsedShadows.push(shadow); return; }
        items.push({ ...effectDefaults(shadow.includes("inset") ? "inset" : "drop"), x: lengths[0], y: lengths[1], blur: lengths[2], spread: lengths[3] || 0, color });
      });
    }
    const readBlurs = (value, type) => {
      if (!value || value === "none") return "";
      for (const match of value.matchAll(/blur\((-?[\d.]+)px\)/g)) items.push({ ...effectDefaults(type), blur: number(match[1], 8) });
      return value.replace(/blur\((-?[\d.]+)px\)/g, "").trim();
    };
    return {
      items,
      base: {
        boxShadow: unparsedShadows.join(", "),
        filter: readBlurs(styles.filter, "layer"),
        backdropFilter: readBlurs(styles.backdropFilter, "backdrop"),
      },
    };
  }

  function renderEffects() {
    const root = $("#effect-list");
    if (!root) return;
    root.replaceChildren();
    state.effects.forEach((effect) => {
      const row = document.createElement("div");
      row.className = "effect-row";
      row.dataset.effectId = effect.id;
      const select = document.createElement("select");
      select.setAttribute("aria-label", "效果类型");
      Object.entries(effectLabels).forEach(([value, label]) => select.add(new Option(label, value)));
      select.value = effect.type;
      const settings = iconButton("settings", "效果设置", "effect-settings");
      const remove = iconButton("trash", "删除效果", "danger remove-effect");
      select.addEventListener("change", () => { effect.type = select.value; updateEffectStyles(); });
      settings.addEventListener("click", () => openEffectSettings(effect, settings));
      remove.addEventListener("click", () => {
        state.effects = state.effects.filter((item) => item.id !== effect.id);
        renderEffects();
        updateEffectStyles();
      });
      row.append(select, settings, remove);
      root.append(row);
    });
  }

  function updateEffectStyles() {
    const shadows = state.effects.filter((item) => ["drop", "inset"].includes(item.type)).map((item) => `${item.type === "inset" ? "inset " : ""}${item.x}px ${item.y}px ${item.blur}px ${item.spread}px ${item.color}`);
    const layerBlurs = state.effects.filter((item) => item.type === "layer").map((item) => `blur(${item.blur}px)`);
    const backdropBlurs = state.effects.filter((item) => item.type === "backdrop").map((item) => `blur(${item.blur}px)`);
    styleOperation("box-shadow", [state.effectBase.boxShadow, ...shadows].filter(Boolean).join(", ") || "none");
    styleOperation("filter", [state.effectBase.filter, ...layerBlurs].filter(Boolean).join(" ") || "none");
    styleOperation("backdrop-filter", [state.effectBase.backdropFilter, ...backdropBlurs].filter(Boolean).join(" ") || "none");
  }

  function openEffectSettings(effect, anchor) {
    state.activeEffectId = effect.id;
    state.effectDraft = { ...effect };
    const simple = ["layer", "backdrop"].includes(effect.type);
    $("#effect-title").textContent = effectLabels[effect.type];
    $("#shadow-controls").classList.toggle("hidden", simple);
    $("#simple-blur-control").classList.toggle("hidden", !simple);
    setValue("shadow-x", effect.x); setValue("shadow-y", effect.y); setValue("shadow-blur", effect.blur); setValue("shadow-spread", effect.spread);
    setValue("simple-blur", effect.blur);
    updateColorField($("#shadow-color"), effect.color);
    showAnchored($("#effect-dialog"), anchor);
  }

  function bindEffects() {
    $("#add-effect").addEventListener("click", () => {
      state.effects.push(effectDefaults("drop"));
      renderEffects();
      updateEffectStyles();
    });
    $("#apply-effect").addEventListener("click", () => {
      const effect = state.effects.find((item) => item.id === state.activeEffectId);
      if (!effect) return;
      if (["layer", "backdrop"].includes(effect.type)) effect.blur = number($("#simple-blur").value, 8);
      else Object.assign(effect, {
        x: number($("#shadow-x").value), y: number($("#shadow-y").value),
        blur: number($("#shadow-blur").value, 8), spread: number($("#shadow-spread").value),
        color: state.effectDraft?.color || effect.color,
      });
      renderEffects();
      updateEffectStyles();
    });
  }

  // 点击预览内「批注」按钮后，直接在选中元素旁打开输入框；确认写入草稿，取消关闭。
  function annotationComposerVisible() {
    return !els.annotationComposer.classList.contains("hidden");
  }

  function showAnnotationComposer(selection) {
    state.selection = selection || state.selection;
    if (!state.selection || !requireEditable(state.selection.fileId)) return;
    // 批注输入框与属性卡片互斥，避免两个浮层同时遮挡画布。
    hidePropertyCard();
    els.annotationComposer.classList.remove("hidden");
    els.annotationComposer.setAttribute("aria-hidden", "false");
    els.annotationComposerCopy.value = "";
    placeAnnotationComposer(state.selection);
    setTimeout(() => els.annotationComposerCopy.focus(), 0);
  }

  function hideAnnotationComposer() {
    if (!els.annotationComposer) return;
    els.annotationComposer.classList.add("hidden");
    els.annotationComposer.setAttribute("aria-hidden", "true");
    els.annotationComposer.style.removeProperty("left");
    els.annotationComposer.style.removeProperty("top");
  }

  // 优先出现在元素下方，空间不足时移到上方，再不足则回退到画布右下角，始终限制在视口内。
  function placeAnnotationComposer(selection) {
    const gap = 10;
    const width = els.annotationComposer.offsetWidth || 300;
    const height = els.annotationComposer.offsetHeight || 150;
    const rect = selectionRootRect(selection);
    let left = window.innerWidth - width - 20;
    let top = window.innerHeight - height - 20;
    if (rect) {
      const below = rect.top + rect.height + gap;
      const above = rect.top - height - gap;
      top = below + height <= window.innerHeight - 12 ? below : (above >= 12 ? above : top);
      left = rect.left;
    }
    left = Math.max(12, Math.min(left, Math.max(12, window.innerWidth - width - 12)));
    top = Math.max(12, Math.min(top, Math.max(12, window.innerHeight - height - 12)));
    els.annotationComposer.style.left = `${Math.round(left)}px`;
    els.annotationComposer.style.top = `${Math.round(top)}px`;
  }

  function confirmAnnotationComposer() {
    const selection = state.selection;
    if (!selection || !requireEditable(selection.fileId)) return;
    const text = els.annotationComposerCopy.value.trim();
    if (!text) return toast("请先输入批注内容。", "warn");
    const identifier = selection.fileId;
    const draft = draftFor(identifier);
    if (selection.rootFileId && selection.rootFileId !== identifier) draft.rootFileIds.add(selection.rootFileId);
    draft.annotations.push({ type: "annotation", id: crypto.randomUUID(), fileId: identifier, fingerprint: selection.fingerprint, text });
    hideAnnotationComposer();
    renderTree(); applyDrafts(); syncDirtyState();
    toast("批注已添加。");
  }

  function openAnnotation(selection, annotation = null) {
    state.selection = selection || state.selection;
    if (!state.selection || !requireEditable(annotation?.fileId || state.selection.fileId)) return;
    state.editingAnnotation = annotation;
    $("#annotation-title").textContent = annotation ? "编辑批注" : "添加批注";
    $("#annotation-copy").value = annotation?.text || "";
    $("#annotation-dialog").showModal();
    setTimeout(() => $("#annotation-copy").focus(), 0);
  }

  function saveAnnotation() {
    if (!state.selection) return;
    if (!requireEditable(state.editingAnnotation?.fileId || state.selection.fileId)) return;
    const text = $("#annotation-copy").value.trim();
    if (!text) return;
    const identifier = state.editingAnnotation?.fileId || state.selection.fileId;
    const draft = draftFor(identifier);
    if (state.selection.rootFileId && state.selection.rootFileId !== identifier) draft.rootFileIds.add(state.selection.rootFileId);
    if (state.editingAnnotation) {
      const index = draft.annotations.findIndex((item) => item.id === state.editingAnnotation.id);
      if (index >= 0) draft.annotations[index].text = text;
    } else {
      draft.annotations.push({ type: "annotation", id: crypto.randomUUID(), fileId: identifier, fingerprint: state.selection.fingerprint, text });
    }
    state.editingAnnotation = null; renderTree(); applyDrafts(); syncDirtyState();
  }

  function deleteAnnotation(annotation) {
    if (!requireEditable(annotation.fileId)) return;
    const draft = draftFor(annotation.fileId, false);
    if (!draft) return;
    draft.annotations = draft.annotations.filter((item) => item.id !== annotation.id);
    renderTree(); applyDrafts(); syncDirtyState();
  }


  async function chooseImage() {
    if (!state.selection || state.selection.element.tag !== "img") return toast("请先选择图片元素。", "warn");
    if (!requireEditable(state.selection.fileId)) return;
    // 使用浏览器原生文件选择器（macOS 上即访达），避免服务端 Tk 对话框在 macOS 挂起。
    const input = $("#image-file-input");
    input.value = ""; // 允许重复选择同一图片时仍触发 change
    input.click();
  }

  async function uploadImage(file) {
    if (file.size > 32 * 1024 * 1024) throw new Error("图片不得超过 32 MiB");
    const response = await fetch("/api/assets/upload", {
      method: "POST",
      headers: {
        "X-YCET-Token": token,
        "Content-Type": "application/octet-stream",
        "X-YCET-Filename": encodeURIComponent(file.name),
      },
      body: file,
      cache: "no-store",
    });
    const body = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
    if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
    return body;
  }

  async function onImageFileSelected() {
    const file = $("#image-file-input").files?.[0];
    if (!file) return;
    try {
      const result = await uploadImage(file);
      const previewUrl = `/api/selected/${result.assetId}?token=${encodeURIComponent(token)}`;
      $("#image-preview").src = previewUrl; $("#image-preview").classList.remove("hidden");
      $("#image-status").textContent = `待替换：${result.name}`;
      const key = `image:${fingerprintKey(state.selection.fingerprint)}`;
      const draft = draftFor(state.selection.fileId);
      const existing = draft?.operations.find((item) => item._key === key) || null;
      // 图片替换同样进入撤回历史：恢复上一次替换操作，或删除操作回到原始图片。
      if (!existing || existing.assetId !== result.assetId) {
        pushUndoEntry({ fileId: state.selection.fileId, key, fingerprint: state.selection.fingerprint, prevOperation: existing ? { ...existing } : null });
      }
      upsertOperation(state.selection.fileId, { type: "image-replace", fingerprint: state.selection.fingerprint, assetId: result.assetId, path: result.path, name: result.name, previewUrl }, key);
    } catch (error) { toast(error.message, "error"); }
    $("#image-file-input").value = "";
  }

  // 恢复默认：只清除当前选中组件的样式、内容、图片草稿；批注保留。
  async function resetCurrent() {
    if (!state.selection) { toast("请先在预览中选择要恢复默认的组件。", "warn"); return; }
    if (!requireEditable(state.selection.fileId)) return;
    await flushActiveInput();
    const key = fingerprintKey(state.selection.fingerprint);
    let removed = 0;
    const removedKeys = new Set();
    for (const identifier of currentFileDraftIds()) {
      const draft = draftFor(identifier, false);
      if (!draft) continue;
      draft.operations = draft.operations.filter((operation) => {
        const matches = fingerprintKey(operation.fingerprint) === key;
        if (matches) { removed += 1; if (operation._key) removedKeys.add(operation._key); }
        return !matches;
      });
    }
    if (!removed) { toast("当前组件没有可以恢复默认的修改。"); return; }
    // 这些属性的撤销记录已失去目标，一并移除，避免撤回时复活旧修改。
    state.undoStack = state.undoStack.filter((batch) => !batch.some((entry) => removedKeys.has(entry.key)));
    updateUndoButton();
    state.staleDrafts.delete(state.selection.fileId);
    renderTree(); applyDrafts(); syncDirtyState();
    postPreview("refresh-selection");
    toast("已将当前组件恢复为默认状态。");
  }

  function requestFiles() {
    return [...state.drafts.entries()].map(([identifier, draft]) => {
      const file = fileById(identifier);
      if (!file) return null;
      const operations = [...draft.annotations, ...draft.operations].map(({ _key, previewUrl, _previewOperations, ...operation }) => operation);
      if (!operations.length) return null;
      return { fileId: identifier, sha256: file.sha256, operations, dependencyGroup: null };
    }).filter(Boolean);
  }

  const REQUEST_STATUS_LABELS = {
    pending: "待交给 Agent",
    processing: "Agent 处理中",
    success: "处理成功",
    partial: "部分成功",
    failed: "处理失败",
    aborted: "已中止",
  };

  function requestStatusNote(request) {
    if (request.status === "pending") return "请将执行指令粘贴到当前 Agent";
    if (request.status === "processing") return "请求涉及的文件暂时锁定编辑";
    return request.reason || `${request.fileCount} 个文件，${request.operationCount} 项操作`;
  }

  function renderRequestStatus() {
    const request = state.activeRequest || state.requests[0] || null;
    const dismissed = Boolean(request?.status === "success" && state.dismissedRequestIds.has(request.requestId));
    els.requestStatus.classList.toggle("hidden", !request || dismissed);
    // 通知浮层出现时把居中 toast 上移，避免两者重叠。
    document.body.classList.toggle("has-notification", Boolean(request && !dismissed));
    if (request) {
      const badge = $("#request-status-badge");
      badge.textContent = REQUEST_STATUS_LABELS[request.status] || request.status;
      badge.className = `request-badge ${request.status}`;
      $("#request-status-id").textContent = request.requestId.slice(0, 8);
      $("#request-status-note").textContent = requestStatusNote(request);
      $("#request-copy").classList.toggle("hidden", request.status !== "pending");
      $("#request-cancel").classList.toggle("hidden", request.status !== "pending");
      $("#request-dismiss").classList.toggle("hidden", request.status !== "success");
    }
    updateSendState();
    updateEditingLock();
  }

  // 发送按钮随草稿状态启停：没有待发送修改时置灰不可点。
  function updateSendState() {
    const send = $("#send-ai");
    const active = isActiveRequest();
    const pending = dirtyIds().length > 0;
    send.disabled = active || !pending;
    send.dataset.tooltip = active ? "当前请求完成或中止后才能再次发送" : pending ? "把当前草稿打包发送给当前会话" : "当前没有待发送的修改";
  }

  function applyRequestListing(listing) {
    if (Number(listing.revision || 0) < state.requestRevision) return;
    state.requestRevision = Number(listing.revision || state.requestRevision);
    state.requests = listing.requests || [];
    state.activeRequest = listing.activeRequest || null;
    renderRequestStatus();
    renderTree();
  }

  function openRequestDialog(request, title = "变更包已生成", copy = "请将以下执行指令粘贴到当前 Agent。工作台不会直接控制 Agent 会话。") {
    $("#request-dialog-title").textContent = title;
    $("#request-dialog-copy").textContent = copy;
    $("#request-meta").classList.toggle("hidden", !request);
    if (request) {
      $("#request-id").textContent = request.requestId;
      $("#request-dialog-status").textContent = REQUEST_STATUS_LABELS[request.status] || request.status;
      $("#request-file-count").textContent = String(request.fileCount);
      $("#request-operation-count").textContent = String(request.operationCount);
    }
    $("#request-instruction").value = request?.instruction || "";
    $("#clipboard-status").textContent = "";
    $("#clipboard-status").className = "clipboard-status";
    $("#request-dialog").showModal();
  }

  async function copyInstruction(instruction = $("#request-instruction").value) {
    const status = $("#clipboard-status");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(instruction);
      status.textContent = "执行指令已复制到剪贴板。";
      status.className = "clipboard-status success";
      return true;
    } catch (_error) {
      status.textContent = "浏览器未允许自动复制，请点击“复制指令”重试或手动选择文本。";
      status.className = "clipboard-status warn";
      return false;
    }
  }

  async function refreshRequestListing() {
    applyRequestListing(await api("/api/requests"));
  }

  function cancelActiveRequest() {
    const request = state.activeRequest;
    if (!request || request.status !== "pending") return;
    confirmAction("取消待处理请求", "取消后不会恢复发送时已清空的草稿。确定取消这个请求吗？", async () => {
      await api(`/api/requests/${encodeURIComponent(request.requestId)}/cancel`, {});
      const results = await api("/api/results");
      state.results = results.results || [];
      state.latestResultId = request.requestId;
      await refreshRequestListing();
      toast("待处理请求已取消；已发送草稿不会恢复。", "warn");
    });
  }

  function showRequestDetails() {
    const request = state.activeRequest || state.requests[0];
    if (!request) return;
    const result = state.results.find((item) => item.requestId === request.requestId);
    if (result && !isActiveRequest(request)) showResults([result]);
    else openRequestDialog(request, "Agent 请求详情");
  }

  function dismissRequestStatus() {
    const request = state.activeRequest || state.requests[0];
    if (!request || request.status !== "success") return;
    // 只关闭当前会话中的成功提示，不删除持久化请求和逐文件结果。
    state.dismissedRequestIds.add(request.requestId);
    renderRequestStatus();
  }

  async function sendRequest() {
    closeAnchoredPopovers();
    await flushActiveInput();
    if (state.staleDrafts.size) return toast("源文件已在外部变化，请刷新后重新编辑再发送。", "error");
    if (isActiveRequest()) return toast("当前 Agent 请求尚未完成，暂时不能再次发送。", "warn");
    const files = requestFiles();
    if (!files.length) return toast("当前会话没有待发送修改。", "warn");
    const button = $("#send-ai"); button.disabled = true;
    try {
      const result = await api("/api/requests", { schemaVersion: 1, files });
      state.drafts.clear(); state.staleDrafts.clear(); state.undoStack = []; updateUndoButton(); renderTree(); applyDrafts(); syncDirtyState();
      selectFile(state.currentFileId, true);
      state.activeRequest = result.request;
      state.requestRevision = Number(result.revision || state.requestRevision);
      state.requests = [result.request, ...state.requests.filter((item) => item.requestId !== result.requestId)];
      renderRequestStatus();
      // 发送结果统一由右下角通知浮层反馈，不再弹出居中 toast 和变更包对话框。
      const copied = await copyInstruction(result.instruction);
      if (!copied) toast("执行指令未能自动复制，请在通知浮层点击复制按钮。", "warn");
    } catch (error) { toast(error.message, "error"); }
    finally { renderRequestStatus(); }
  }

  function showResults(results) {
    const latest = results[0];
    if (!latest) return;
    const root = $("#result-list"); root.replaceChildren();
    for (const item of latest.items || []) {
      const row = document.createElement("div"); row.className = "result-item";
      const status = document.createElement("b"); status.className = item.status || "failed"; status.textContent = ({ success: "成功", failed: "失败", conflict: "冲突" })[item.status] || item.status;
      const copy = document.createElement("span"); copy.textContent = `${item.path || item.fileId || "未知文件"}${item.reason ? `：${item.reason}` : ""}`;
      row.append(status, copy); root.append(row);
    }
    if (!latest.items?.length) root.textContent = latest.reason || "该批次没有文件结果。";
    $("#result-dialog").showModal();
  }

  function enterClosedState() {
    state.serviceClosed = true;
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = null;
    state.drafts.clear();
    state.staleDrafts.clear();
    state.undoStack = [];
    state.pendingUndoBatch = null;
    state.selection = null;
    state.editingAnnotation = null;
    clearSelectionPanel();
    els.connectionDot.classList.add("offline");
    els.connectionCopy.textContent = "服务已关闭";
    document.title = "Prototype Studio - 已关闭";
    els.serviceClosed.classList.remove("hidden");
  }

  async function shutdownWorkbench() {
    const button = $("#shutdown-workbench");
    button.disabled = true;
    try {
      await api("/api/shutdown", {});
      enterClosedState();
    } catch (error) {
      button.disabled = false;
      toast(`关闭工作台失败：${error.message}`, "error");
    }
  }

  function confirmShutdown() {
    const dirtyCount = dirtyIds().length;
    const copy = dirtyCount
      ? `当前有 ${dirtyCount} 个 HTML 文件包含未发送修改。关闭进程后，这些批注、样式、内容、图片和 CSS 草稿将全部丢失；已生成的 Agent 请求不会被取消。`
      : "关闭后需要通过 Skill 重新启动工作台；已生成或正在执行的 Agent 请求不会被取消。";
    confirmAction("关闭工作台进程", copy, shutdownWorkbench, "关闭进程");
  }

  function refreshPreviewAfterAgentResult() {
    // Agent 完成一轮处理后，无会话草稿时强制刷新当前预览；有草稿时保留草稿避免覆盖未发送修改。
    if (!hasDraft(state.currentFileId) && fileById(state.currentFileId)) selectFile(state.currentFileId, true);
  }

  // 服务端与前端版本握手：旧工作台进程仍在运行时（Python 代码未更新），这里给出明确提示。
  function applyConnectionStatus(serviceState) {
    const serverVersion = serviceState?.serverVersion || "";
    const mismatched = serverVersion !== WORKBENCH_VERSION;
    els.connectionDot.classList.toggle("offline", mismatched);
    els.connectionCopy.textContent = mismatched
      ? (serverVersion ? `服务端 ${serverVersion}` : "服务端版本过旧")
      : serviceState?.locked ? "功能五打包中" : "本地工作区";
    els.connectionCopy.title = mismatched ? "界面与服务端代码版本不一致，请关闭当前工作台后重新打开。" : "";
    if (mismatched && !state.versionWarned) {
      state.versionWarned = true;
      toast(`工作台服务端版本（${serverVersion || "未知"}）与界面（${WORKBENCH_VERSION}）不一致，请关闭后重新打开工作台。`, "warn");
    }
    return !mismatched;
  }

  async function poll() {
    if (state.serviceClosed) return;
    try {
      const [workspace, serviceState, requests, results] = await Promise.all([api("/api/workspace"), api("/api/state"), api("/api/requests"), api("/api/results")]);
      applyConnectionStatus(serviceState);
      const currentBefore = fileById(state.currentFileId);
      const previousSha = currentBefore?.sha256;
      for (const file of workspace.files) {
        const old = state.lastSha.get(file.id);
        if (old && old !== file.sha256) {
          if (hasDraft(file.id)) { state.staleDrafts.add(file.id); toast(`“${file.name}”已在外部变化，旧草稿不能发送。`, "warn"); }
          else if (file.id === state.currentFileId) setTimeout(() => selectFile(file.id, true), 0);
        }
        state.lastSha.set(file.id, file.sha256);
      }
      state.workspace = workspace;
      if (Number(requests.revision || 0) >= state.requestRevision) {
        state.requestRevision = Number(requests.revision || state.requestRevision);
        state.requests = requests.requests || [];
        state.activeRequest = requests.activeRequest || null;
      }
      state.results = results.results || [];
      if (!previousSha && state.currentFileId && !fileById(state.currentFileId)) selectFile(workspace.currentFileId, true);
      renderTree();
      renderRequestStatus();
      const latest = state.results[0];
      if (latest?.requestId && latest.requestId !== state.latestResultId) {
        state.latestResultId = latest.requestId;
        // Agent 完成一轮处理后自动同步到磁盘最新状态：无会话草稿时强制刷新当前预览，
        // 文件树已在上方按最新工作区重绘，切回其他文件时也会加载最新内容。
        refreshPreviewAfterAgentResult();
        showResults(state.results);
      }
    } catch (_error) {
      els.connectionDot.classList.add("offline"); els.connectionCopy.textContent = "服务已关闭";
    }
  }

  async function refreshProjectFiles(button = $("#refresh-files")) {
    const known = new Set(state.workspace.files.map((file) => file.id));
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      // 刷新 = 双向对账：添加磁盘上新增的原型文件，并清理磁盘上已移除的文件记录。
      const workspace = await api("/api/workspace/sync", { paths: [], restoreHidden: true, pruneMissing: true });
      const added = workspace.files.filter((file) => file.source === "project" && !known.has(file.id));
      const alive = new Set(workspace.files.map((file) => file.id));
      const removed = [...known].filter((identifier) => !alive.has(identifier));
      if (removed.length) {
        removed.forEach((identifier) => { state.drafts.delete(identifier); state.staleDrafts.delete(identifier); });
        dropUndoForFileIds(removed);
      }
      state.workspace = workspace;
      if (!fileById(state.currentFileId)) selectFile(workspace.currentFileId, true);
      else renderTree();
      const parts = [];
      if (added.length) parts.push(`新增 ${added.length} 个`);
      if (removed.length) parts.push(`清理 ${removed.length} 个已移除`);
      toast(parts.length ? `文件栏已更新：${parts.join("，")}。` : "项目 HTML 文件已是最新。");
    } catch (error) { toast(error.message, "error"); }
    finally { button.disabled = false; button.removeAttribute("aria-busy"); }
  }

  async function cleanupMissingFiles(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const workspace = await api("/api/workspace/cleanup-missing", {});
      state.workspace = workspace;
      if (!fileById(state.currentFileId)) selectFile(workspace.currentFileId, true);
      else renderTree();
      toast("已清理缺失 HTML 的工作区记录。" );
    } catch (error) { toast(error.message, "error"); }
    finally { button.disabled = false; }
  }

  // 画布右下角常驻半透明鼠标图标；有可预览文件时显示，空工作区或文件缺失时隐藏。
  function renderCanvasHints() {
    const file = fileById(state.currentFileId);
    els.canvasHint.classList.toggle("hidden", !file || file.missing);
  }

  function updateSelectMode(active) {
    state.selectMode = active;
    els.selectMode.classList.toggle("active", active);
    $("span", els.selectMode).textContent = active ? "正在选择" : "选择元素";
    if (!active) hideAnnotationComposer();
    renderCanvasHints();
    postPreview("select-mode", { active });
  }

  function bindChrome() {
    $("#shutdown-workbench").addEventListener("click", confirmShutdown);
    $("#refresh-files").addEventListener("click", () => refreshProjectFiles());
    $("#cleanup-missing-files").addEventListener("click", cleanupMissingFiles);
    $("#refresh-fonts").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try { await loadSystemFonts(true); toast("本机字体清单已刷新。" ); }
      catch (error) { toast(error.message, "error"); }
      finally { button.disabled = false; }
    });
    els.search.addEventListener("input", renderTree);
    // 文件栏折叠规则：默认折叠为导轨，边缘悬停临时展开，点击固定展开。
    const bindPanel = (panel, button, edge, collapsedKey, temporaryKey, className, label) => {
      let timer;
      const render = () => {
        const collapsed = state[collapsedKey] && !state[temporaryKey];
        els.layout.classList.toggle(className, collapsed);
        button.setAttribute("aria-expanded", String(!collapsed));
        // 只有“固定展开”时按钮才显示蓝色按下态；悬停边缘的临时展开不算固定。
        button.setAttribute("aria-pressed", String(!state[collapsedKey]));
        const text = state[temporaryKey] ? `保持${label}展开` : `${collapsed ? "展开" : "折叠"}${label}`;
        button.setAttribute("aria-label", text);
        button.dataset.tooltip = text;
      };
      const hideTemporary = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!state[collapsedKey] || !state[temporaryKey] || panel.matches(":hover") || edge.matches(":hover") || (panel.contains(document.activeElement) && document.activeElement !== button) || $(".anchored-popover[open]")) return;
          state[temporaryKey] = false;
          render();
        }, 200);
      };
      button.addEventListener("click", () => {
        clearTimeout(timer);
        state[collapsedKey] = !state[collapsedKey];
        state[temporaryKey] = false;
        render();
      });
      // 边缘热区和侧栏视为同一悬停区域，重新进入时取消旧收起任务。
      const revealTemporary = () => {
        clearTimeout(timer);
        if (state[collapsedKey] && !state[temporaryKey]) { state[temporaryKey] = true; render(); }
      };
      edge.addEventListener("mouseenter", revealTemporary);
      edge.addEventListener("mouseleave", hideTemporary);
      panel.addEventListener("mouseenter", revealTemporary);
      panel.addEventListener("mouseleave", hideTemporary);
      panel.addEventListener("focusout", hideTemporary);
      $$(".anchored-popover").forEach((dialog) => dialog.addEventListener("close", hideTemporary));
      render();
    };
    bindPanel(els.sidebar, $("#collapse-sidebar"), $("#edge-reveal"), "sidebarCollapsed", "temporarySidebar", "sidebar-collapsed", "文件栏");
    bindPropertyCardDrag();
    $("#toggle-theme").addEventListener("click", () => {
      state.theme = state.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = state.theme;
      const button = $("#toggle-theme"), dark = state.theme === "dark";
      button.setAttribute("aria-pressed", String(dark));
      button.setAttribute("aria-label", dark ? "切换浅色模式" : "切换深色模式");
      button.dataset.tooltip = button.getAttribute("aria-label");
      $("use", button).setAttribute("href", `/assets/icons.svg#${dark ? "sun" : "moon"}`);
      postPreview("theme", { theme: state.theme });
    });
    $("#refresh-preview").addEventListener("click", async () => {
      if (state.staleDrafts.has(state.currentFileId)) {
        state.drafts.delete(state.currentFileId);
        state.staleDrafts.delete(state.currentFileId);
        renderTree();
        syncDirtyState();
        toast("源文件已刷新；该文件基于旧摘要的草稿已丢弃，请重新编辑。", "warn");
      }
      // 刷新页面 = 以磁盘为准同步文件栏（新增/删除）并重新加载当前预览。
      await refreshProjectFiles();
      if (state.currentFileId) selectFile(state.currentFileId, true);
      toast("预览页面已刷新。");
    });
    els.selectMode.addEventListener("click", () => updateSelectMode(!state.selectMode));
    els.clearModifications.addEventListener("click", clearCurrentModifications);
    // 标签状态与键盘焦点同步；切换只影响面板，不清空草稿。
    const inspectorTabs = $$(".tabs .tab");
    inspectorTabs.forEach((button, index) => {
      button.addEventListener("click", () => {
        inspectorTabs.forEach((item) => {
          const active = item === button;
          item.classList.toggle("active", active);
          item.setAttribute("aria-selected", String(active));
          item.tabIndex = active ? 0 : -1;
        });
        $$(".tab-panel").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.panel !== button.dataset.tab));
      });
      button.addEventListener("keydown", (event) => {
        const target = event.key === "Home" ? 0 : event.key === "End" ? inspectorTabs.length - 1 : event.key === "ArrowRight" ? (index + 1) % inspectorTabs.length : event.key === "ArrowLeft" ? (index + inspectorTabs.length - 1) % inspectorTabs.length : null;
        if (target === null) return;
        event.preventDefault();
        inspectorTabs[target].click();
        inspectorTabs[target].focus();
      });
    });
    $("#undo-changes").addEventListener("click", undoLast);
    $("#reset-current").addEventListener("click", resetCurrent);
    $("#send-ai").addEventListener("click", sendRequest);
    $("#copy-instruction").addEventListener("click", async () => {
      const copyTask = copyInstruction();
      $("#request-dialog").close();
      const copied = await copyTask;
      toast(copied ? "执行指令已复制。" : "无法自动复制，请从请求详情中重试。", copied ? "" : "warn");
    });
    $("#request-copy").addEventListener("click", async () => {
      const copied = await copyInstruction(state.activeRequest?.instruction || state.requests[0]?.instruction || "");
      toast(copied ? "执行指令已再次复制。" : "无法自动复制，请在详情中手动选择指令。", copied ? "" : "warn");
    });
    $("#request-cancel").addEventListener("click", cancelActiveRequest);
    $("#request-dismiss").addEventListener("click", dismissRequestStatus);
    $("#request-details").addEventListener("click", showRequestDetails);
    $("#save-annotation").addEventListener("click", saveAnnotation); $("#choose-image").addEventListener("click", chooseImage); $("#image-file-input").addEventListener("change", onImageFileSelected);
    $("#confirm-annotation-composer").addEventListener("click", confirmAnnotationComposer);
    $("#cancel-annotation-composer").addEventListener("click", hideAnnotationComposer);
    $("#close-annotation-composer").addEventListener("click", hideAnnotationComposer);
    els.annotationComposerCopy.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.stopPropagation(); hideAnnotationComposer(); }
      else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); confirmAnnotationComposer(); }
    });
    let tooltipTimer;
    const showTooltip = (target, point) => {
      els.tooltip.textContent = target.dataset.tooltip;
      els.tooltip.style.left = "0px";
      els.tooltip.style.top = "0px";
      els.tooltip.classList.remove("hidden");
      const rect = els.tooltip.getBoundingClientRect();
      const gap = 10;
      const edge = 8;
      // 靠近视口边缘时反向放置，避免提示被压缩后异常换行。
      const left = point.x + gap + rect.width <= innerWidth - edge ? point.x + gap : point.x - gap - rect.width;
      const top = point.y + gap + rect.height <= innerHeight - edge ? point.y + gap : point.y - gap - rect.height;
      els.tooltip.style.left = `${Math.max(edge, Math.min(innerWidth - edge - rect.width, left))}px`;
      els.tooltip.style.top = `${Math.max(edge, Math.min(innerHeight - edge - rect.height, top))}px`;
    };
    document.addEventListener("mousemove", (event) => {
      const target = event.target.closest?.("[data-tooltip]");
      clearTimeout(tooltipTimer);
      if (!target) return els.tooltip.classList.add("hidden");
      const point = { x: event.clientX, y: event.clientY };
      // 文件行与文件夹行悬停后立即展示完整名称；其他按钮保留 500ms 防抖，避免鼠标经过时频繁闪烁。
      if (target.matches(".file-row, .group-row")) { showTooltip(target, point); return; }
      tooltipTimer = setTimeout(() => showTooltip(target, point), 500);
    });
    // 点击后立即收起提示气泡：按钮点击后可能立即隐藏（如关闭通知），否则气泡会一直停留。
    document.addEventListener("click", () => { clearTimeout(tooltipTimer); els.tooltip.classList.add("hidden"); });
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== location.origin || event.source !== els.frame.contentWindow) return;
    const message = event.data || {};
    if (message.channel !== CHANNEL) return;
    if (message.type === "ready") {
      postPreview("theme", { theme: state.theme });
      postPreview("select-mode", { active: state.selectMode }); applyDrafts();
    } else if (message.type === "metrics") {
      state.previewMetrics = message.metrics;
      resizePreviewShell(message.metrics);
    } else if (message.type === "selection") {
      if (!message.selection) { clearCurrentSelection(); return; }
      populateSelection(message.selection);
      // 属性卡片只在点击「属性」按钮后出现；卡片已打开时跟随选区重新定位。
      if (state.propertyCardOpen) placePropertyCard(message.selection);
    } else if (message.type === "property-request" && message.selection) {
      // 卡片已打开且仍是同一选区时，再次点击「属性」按钮切换为关闭。
      const reopening = state.propertyCardOpen && state.selection
        && fingerprintKey(state.selection.fingerprint) === fingerprintKey(message.selection.fingerprint);
      populateSelection(message.selection);
      if (reopening) hidePropertyCard(); else showPropertyCard(message.selection);
    } else if (message.type === "annotation-request" && message.selection) {
      populateSelection(message.selection);
      showAnnotationComposer(message.selection);
    } else if (message.type === "annotation-edit") openAnnotation(null, message.annotation);
    else if (message.type === "annotation-delete") confirmAction("删除批注", "删除当前批注内容？该操作只影响会话草稿。", () => deleteAnnotation(message.annotation));
    else if (message.type === "canvas-wheel") {
      const point = previewPointToPage(message.point);
      setZoom(state.zoom + (message.deltaY < 0 ? 5 : -5), point);
    } else if (message.type === "canvas-pan-start" && (state.zoom > 100 || message.scrollable)) {
      state.remotePanPoint = previewPointToPage(message.point);
      state.remotePanMode = state.zoom > 100 ? "zoom" : "scroll";
      els.viewport.classList.add("panning");
    } else if (message.type === "canvas-pan-move" && state.remotePanPoint) {
      const point = previewPointToPage(message.point);
      if (state.remotePanMode === "zoom") {
        state.pan.x += point.x - state.remotePanPoint.x;
        state.pan.y += point.y - state.remotePanPoint.y;
        updateZoom(false);
      } else {
        postPreview("scroll-page", { deltaX: state.remotePanPoint.x - point.x, deltaY: state.remotePanPoint.y - point.y });
      }
      state.remotePanPoint = point;
    } else if (message.type === "canvas-pan-end") {
      state.remotePanPoint = null;
      state.remotePanMode = null;
      els.viewport.classList.remove("panning");
    }
  });

  async function init() {
    if (!token) return toast("缺少工作台实例令牌，请通过 ensure 命令重新打开。", "error");
    bindChrome(); bindCanvas(); bindPropertyInputs(); bindColors(); bindEffects();
    new ResizeObserver(() => resizePreviewShell()).observe(els.viewport);
    // 窗口缩小时将已打开的浮层收回视口，避免沿用旧坐标被裁切。
    window.addEventListener("resize", () => {
      els.tooltip.classList.add("hidden");
      $$(".anchored-popover[open]").forEach((dialog) => {
        const rect = dialog.getBoundingClientRect();
        dialog.style.left = `${clamp(rect.left, 8, innerWidth - rect.width - 8)}px`;
        dialog.style.top = `${clamp(rect.top, 8, innerHeight - rect.height - 8)}px`;
      });
    });
    try {
      const [workspace, serviceState, requests, results] = await Promise.all([api("/api/workspace"), api("/api/state"), api("/api/requests"), api("/api/results")]);
      applyConnectionStatus(serviceState);
      state.workspace = workspace;
      state.requests = requests.requests || [];
      state.activeRequest = requests.activeRequest || null;
      state.requestRevision = Number(requests.revision || 0);
      state.results = results.results || [];
      state.latestResultId = state.results[0]?.requestId || null;
      await loadSystemFonts(false);
      state.currentFileId = state.workspace.currentFileId;
      state.workspace.files.forEach((file) => state.lastSha.set(file.id, file.sha256));
      els.project.textContent = state.workspace.projectName; renderTree(); selectFile(state.currentFileId, true);
      renderRequestStatus();
      state.pollTimer = setInterval(poll, 2000);
    } catch (error) { toast(error.message, "error"); els.connectionDot.classList.add("offline"); }
  }

  init();
})();
