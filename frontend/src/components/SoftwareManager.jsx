import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  FileText,
  FolderPlus,
  FolderTree,
  GripVertical,
  Link2,
  Plus,
  Save,
  Search,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import ServiceDetailLayout from "./ServiceDetailLayout";
import { apiRequest } from "../lib/api";
import { useSiteContent } from "../context/SiteContentContext";

function removeDocumentReferences(value, key, urls) {
  if (Array.isArray(value)) {
    return value
      .map((item) => removeDocumentReferences(item, key, urls))
      .filter((item) => item !== null);
  }
  if (value && typeof value === "object") {
    if (
      value.resourceKey === key ||
      urls.includes(value.url) ||
      urls.includes(value.href)
    )
      return null;
    const cleaned = Object.fromEntries(
      Object.entries(value).map(([name, item]) => [
        name,
        removeDocumentReferences(item, key, urls),
      ]),
    );
    if (
      value.references?.length &&
      !cleaned.references?.length &&
      !cleaned.children?.length
    )
      return null;
    return cleaned;
  }
  return typeof value === "string" && urls.includes(value) ? "" : value;
}

const SOFTWARE_SECTION_TITLE = "Supported Software Families";
const ACCEPTED_RESOURCE_TYPES =
  ".pdf,.png,.jpg,.jpeg,.gif,.webp,.svg,.mp4,.webm,.html,.txt";

function createId(prefix) {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function prepareReference(reference = {}) {
  return {
    ...reference,
    id: reference.id ?? createId("software-reference"),
    label: reference.label ?? "Open resource",
    url: reference.url ?? "",
    type: reference.type ?? "link",
    resourceKey: reference.resourceKey ?? "",
  };
}

function prepareNode(node = {}, prefix = "software-item") {
  return {
    ...node,
    id: node.id ?? createId(prefix),
    text: node.text ?? "",
    status: node.status === "draft" ? "draft" : "published",
    platform:
      node.platform?.trim().toLocaleLowerCase() === "general"
        ? ""
        : (node.platform ?? ""),
    references: Array.isArray(node.references)
      ? node.references.map(prepareReference)
      : [],
    children: Array.isArray(node.children)
      ? node.children.map((child) => prepareNode(child))
      : [],
  };
}

function softwareSection(service) {
  return (
    service?.details?.find(
      (section) => section.title === SOFTWARE_SECTION_TITLE,
    ) ?? { title: SOFTWARE_SECTION_TITLE, items: [] }
  );
}

function prepareService(service) {
  if (!service) return null;
  const prepared = clone(service);
  prepared.details = Array.isArray(prepared.details) ? prepared.details : [];
  const sectionIndex = prepared.details.findIndex(
    (section) => section.title === SOFTWARE_SECTION_TITLE,
  );
  const section = sectionIndex >= 0 ? prepared.details[sectionIndex] : {};
  const nextSection = {
    ...section,
    title: SOFTWARE_SECTION_TITLE,
    items: (section.items ?? []).map((item) =>
      prepareNode(item, "software-family"),
    ),
  };
  if (sectionIndex >= 0) prepared.details[sectionIndex] = nextSection;
  else prepared.details.unshift(nextSection);
  return prepared;
}

function createNode(text = "New item", status = "draft") {
  return {
    id: createId("software-item"),
    text,
    status,
    version: "",
    platform: "",
    moreText: "",
    moreItems: [],
    references: [],
    children: [],
  };
}

function cloneWithFreshIds(node) {
  const copied = clone(node);
  copied.id = createId("software-item");
  copied.references = (copied.references ?? []).map((reference) => ({
    ...reference,
    id: createId("software-reference"),
  }));
  copied.children = (copied.children ?? []).map(cloneWithFreshIds);
  return copied;
}

function findNode(items, id) {
  for (const item of items ?? []) {
    if (item.id === id) return item;
    const nested = findNode(item.children, id);
    if (nested) return nested;
  }
  return null;
}

function updateNodeInTree(items, id, updater) {
  return (items ?? []).map((item) => {
    if (item.id === id) return updater(item);
    if (!item.children?.length) return item;
    return {
      ...item,
      children: updateNodeInTree(item.children, id, updater),
    };
  });
}

function removeNodeFromTree(items, id) {
  let removed = null;
  const nextItems = [];

  for (const item of items ?? []) {
    if (item.id === id) {
      removed = item;
      continue;
    }
    if (!removed && item.children?.length) {
      const result = removeNodeFromTree(item.children, id);
      if (result.removed) {
        removed = result.removed;
        nextItems.push({ ...item, children: result.items });
        continue;
      }
    }
    nextItems.push(item);
  }

  return { items: nextItems, removed };
}

function insertAfterNode(items, targetId, node) {
  const next = [];
  for (const item of items ?? []) {
    next.push(item);
    if (item.id === targetId) {
      next.push(node);
      continue;
    }
    if (item.children?.length) {
      next[next.length - 1] = {
        ...item,
        children: insertAfterNode(item.children, targetId, node),
      };
    }
  }
  return next;
}

function reorderNode(items, id, offset) {
  const index = (items ?? []).findIndex((item) => item.id === id);
  if (index >= 0) {
    const targetIndex = index + offset;
    if (targetIndex < 0 || targetIndex >= items.length) return items;
    const next = [...items];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    return next;
  }

  return (items ?? []).map((item) =>
    item.children?.length
      ? { ...item, children: reorderNode(item.children, id, offset) }
      : item,
  );
}

function moveNodeToParent(items, sourceId, parentId) {
  if (!sourceId || sourceId === parentId) return items;
  const source = findNode(items, sourceId);
  if (!source || (parentId && findNode(source.children, parentId)))
    return items;

  const result = removeNodeFromTree(items, sourceId);
  if (!result.removed) return items;
  if (!parentId) return [...result.items, result.removed];

  return updateNodeInTree(result.items, parentId, (parent) => ({
    ...parent,
    children: [...(parent.children ?? []), result.removed],
  }));
}

function insertNodeRelative(items, targetId, node, position) {
  const targetIndex = (items ?? []).findIndex((item) => item.id === targetId);
  if (targetIndex >= 0) {
    const next = [...items];
    next.splice(targetIndex + (position === "after" ? 1 : 0), 0, node);
    return { items: next, inserted: true };
  }

  let inserted = false;
  const nextItems = (items ?? []).map((item) => {
    if (inserted || !item.children?.length) return item;
    const result = insertNodeRelative(item.children, targetId, node, position);
    if (!result.inserted) return item;
    inserted = true;
    return { ...item, children: result.items };
  });
  return { items: nextItems, inserted };
}

function moveNodeRelative(items, sourceId, targetId, position) {
  if (!sourceId || sourceId === targetId) return items;
  const source = findNode(items, sourceId);
  if (!source || findNode(source.children, targetId)) return items;

  const removed = removeNodeFromTree(items, sourceId);
  if (!removed.removed) return items;
  const inserted = insertNodeRelative(
    removed.items,
    targetId,
    removed.removed,
    position,
  );
  return inserted.inserted ? inserted.items : items;
}

function filterTree(items, query) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return items;

  return (items ?? []).flatMap((item) => {
    const children = filterTree(item.children, normalizedQuery);
    const searchableText = [
      item.text,
      item.version,
      item.platform,
      item.moreText,
      ...(item.references ?? []).flatMap((reference) => [
        reference.label,
        reference.url,
      ]),
    ]
      .join(" ")
      .toLocaleLowerCase();
    return searchableText.includes(normalizedQuery) || children.length
      ? [{ ...item, children }]
      : [];
  });
}

function countDescendants(node) {
  return (node.children ?? []).reduce(
    (total, child) => total + 1 + countDescendants(child),
    0,
  );
}

function findUntitledNode(items) {
  for (const item of items ?? []) {
    if (!item.text?.trim()) return item;
    const nested = findUntitledNode(item.children);
    if (nested) return nested;
  }
  return null;
}

function resourceType(resource) {
  if (resource.mediaType === "application/pdf") return "pdf";
  if (resource.mediaType?.startsWith("image/")) return "image";
  return "link";
}

function resourceChild(resource) {
  const title = resource.displayName.replace(/\.[^.]+$/, "");
  return {
    ...createNode(title || resource.displayName, "published"),
    references: [
      {
        id: createId("software-reference"),
        label: `Open ${title || resource.displayName}`,
        type: resourceType(resource),
        url: resource.url,
        resourceKey: resource.key,
      },
    ],
  };
}

function inputClass(extra = "") {
  return `rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-cicBlue focus:ring-2 focus:ring-cicBlue/10 ${extra}`;
}

function statusClass(status) {
  return status === "draft"
    ? "bg-amber-100 text-amber-800"
    : "bg-emerald-100 text-emerald-800";
}

function DropZone({ label, compact = false, disabled = false, onFiles }) {
  const [active, setActive] = useState(false);

  return (
    <label
      onDragEnter={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!disabled) setActive(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setActive(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setActive(false);
        if (!disabled && event.dataTransfer.files.length) {
          onFiles(Array.from(event.dataTransfer.files));
        }
      }}
      className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed text-center font-semibold transition ${
        compact ? "px-3 py-2 text-xs" : "min-h-28 px-5 py-5 text-sm"
      } ${
        active
          ? "border-cicBlue bg-blue-50 text-cicBlue"
          : "border-slate-300 bg-slate-50 text-slate-600 hover:border-cicBlue hover:bg-blue-50/50 hover:text-cicBlue"
      } ${disabled ? "cursor-wait opacity-50" : ""}`}
    >
      <UploadCloud className={compact ? "h-4 w-4" : "h-5 w-5"} />
      <span>{label}</span>
      <input
        type="file"
        multiple
        accept={ACCEPTED_RESOURCE_TYPES}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length) onFiles(files);
          event.target.value = "";
        }}
      />
    </label>
  );
}

function TreeNode({
  node,
  depth,
  selectedId,
  expandedIds,
  searchActive,
  draggedNodeId,
  dragOverId,
  dragPosition,
  onSelect,
  onToggle,
  onDragStart,
  onDragEnd,
  onNodeDrop,
  onFileDrop,
  onDragOverNode,
}) {
  const expanded = searchActive || expandedIds.has(node.id);
  const hasChildren = node.children?.length > 0;
  const hasDocument = node.references?.some((reference) => reference.url);

  return (
    <div>
      <div
        draggable
        onDragStart={(event) => {
          event.stopPropagation();
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", node.id);
          onDragStart(node.id);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const bounds = event.currentTarget.getBoundingClientRect();
          const relativeY = (event.clientY - bounds.top) / bounds.height;
          const position = event.dataTransfer.types.includes("Files")
            ? "inside"
            : relativeY < 0.28
              ? "before"
              : relativeY > 0.72
                ? "after"
                : "inside";
          onDragOverNode(node.id, position);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (event.dataTransfer.files.length) {
            onFileDrop(node.id, Array.from(event.dataTransfer.files));
            onDragEnd();
          } else {
            onNodeDrop(
              draggedNodeId || event.dataTransfer.getData("text/plain"),
              node.id,
              dragPosition || "inside",
            );
          }
        }}
        className={`group relative flex items-center gap-1 rounded-xl border py-2 pr-2 transition ${
          selectedId === node.id
            ? "border-cicBlue bg-blue-50"
            : dragOverId === node.id && dragPosition === "inside"
              ? "border-cicBlue bg-blue-50/70"
              : "border-transparent hover:border-slate-200 hover:bg-white"
        }`}
        style={{ paddingLeft: `${Math.min(depth, 10) * 1.15 + 0.4}rem` }}
      >
        {dragOverId === node.id && dragPosition === "before" ? (
          <span className="pointer-events-none absolute -top-0.5 left-1 right-1 h-0.5 rounded-full bg-cicBlue" />
        ) : null}
        {dragOverId === node.id && dragPosition === "after" ? (
          <span className="pointer-events-none absolute -bottom-0.5 left-1 right-1 h-0.5 rounded-full bg-cicBlue" />
        ) : null}
        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300 group-hover:text-slate-500" />
        <button
          type="button"
          onClick={() => hasChildren && onToggle(node.id)}
          className={`rounded p-0.5 text-slate-500 ${hasChildren ? "hover:bg-slate-200" : "invisible"}`}
          aria-label={expanded ? "Collapse children" : "Expand children"}
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </button>
        {hasDocument ? (
          <FileText className="h-4 w-4 shrink-0 text-cicBlue" />
        ) : (
          <FolderTree className="h-4 w-4 shrink-0 text-slate-400" />
        )}
        <button
          type="button"
          onClick={() => onSelect(node.id)}
          className="min-w-0 flex-1 truncate py-0.5 text-left text-sm font-semibold text-slate-800"
          title={node.text}
        >
          {node.text || "Untitled item"}
        </button>
        <span
          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${statusClass(node.status)}`}
        >
          {node.status}
        </span>
      </div>

      {hasChildren && expanded ? (
        <div className="relative ml-3 border-l border-slate-200">
          {node.children.map((child) => (
            <TreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedId={selectedId}
              expandedIds={expandedIds}
              searchActive={searchActive}
              draggedNodeId={draggedNodeId}
              dragOverId={dragOverId}
              dragPosition={dragPosition}
              onSelect={onSelect}
              onToggle={onToggle}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onNodeDrop={onNodeDrop}
              onFileDrop={onFileDrop}
              onDragOverNode={onDragOverNode}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function SoftwareManager({
  services,
  setServices,
  adminToken,
  setMessage,
}) {
  const sourceService = services.find(
    (service) => service.slug === "software-support",
  );
  const [draft, setDraft] = useState(() => prepareService(sourceService));
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [searchText, setSearchText] = useState("");
  const [resourceSearch, setResourceSearch] = useState("");
  const [selectedResourceKey, setSelectedResourceKey] = useState("");
  const [resources, setResources] = useState([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const { applyContent, teams } = useSiteContent();
  const preserveDraft = useRef(false);
  const [draggedNodeId, setDraggedNodeId] = useState("");
  const [dragOverId, setDragOverId] = useState("");
  const [dragPosition, setDragPosition] = useState("inside");

  useEffect(() => {
    if (preserveDraft.current) {
      preserveDraft.current = false;
      return;
    }
    setDraft(prepareService(sourceService));
  }, [sourceService]);

  useEffect(() => {
    apiRequest("/admin/resources", { token: adminToken })
      .then((items) => setResources(Array.isArray(items) ? items : []))
      .catch((error) => setMessage({ type: "error", text: error.message }));
  }, [adminToken, setMessage]);

  const nodes = useMemo(() => softwareSection(draft).items ?? [], [draft]);
  const selectedNode = findNode(nodes, selectedNodeId);
  const visibleNodes = useMemo(
    () => filterTree(nodes, searchText),
    [nodes, searchText],
  );
  const filteredResources = resources.filter((resource) =>
    `${resource.displayName ?? ""} ${resource.key ?? ""} ${resource.mediaType ?? ""}`
      .toLocaleLowerCase()
      .includes(resourceSearch.trim().toLocaleLowerCase()),
  );

  const updateNodes = (updater) => {
    setDraft((current) => {
      const next = clone(current);
      const sectionIndex = next.details.findIndex(
        (section) => section.title === SOFTWARE_SECTION_TITLE,
      );
      next.details[sectionIndex].items = updater(
        next.details[sectionIndex].items ?? [],
      );
      return next;
    });
  };

  const updateNode = (nodeId, updater) => {
    updateNodes((items) => updateNodeInTree(items, nodeId, updater));
  };

  const expandNode = (nodeId) => {
    if (!nodeId) return;
    setExpandedIds((current) => new Set([...current, nodeId]));
  };

  const addRootNode = () => {
    const node = createNode("New software family");
    updateNodes((items) => [...items, node]);
    setSelectedNodeId(node.id);
  };

  const addChildNode = () => {
    if (!selectedNode) return;
    const child = createNode("New child item");
    updateNode(selectedNode.id, (node) => ({
      ...node,
      children: [...(node.children ?? []), child],
    }));
    expandNode(selectedNode.id);
    setSelectedNodeId(child.id);
  };

  const addLinkChild = () => {
    if (!selectedNode) return;
    const child = {
      ...createNode("New link", "published"),
      references: [
        {
          id: createId("software-reference"),
          label: "Open link",
          type: "link",
          url: "",
          resourceKey: "",
        },
      ],
    };
    updateNode(selectedNode.id, (node) => ({
      ...node,
      children: [...(node.children ?? []), child],
    }));
    expandNode(selectedNode.id);
    setSelectedNodeId(child.id);
  };

  const duplicateSelectedNode = () => {
    if (!selectedNode) return;
    const copied = cloneWithFreshIds(selectedNode);
    copied.text = `${selectedNode.text} Copy`;
    copied.status = "draft";
    updateNodes((items) => insertAfterNode(items, selectedNode.id, copied));
    setSelectedNodeId(copied.id);
  };

  const deleteSelectedNode = () => {
    if (!selectedNode) return;
    const descendants = countDescendants(selectedNode);
    const detail = descendants
      ? ` and its ${descendants} child ${descendants === 1 ? "item" : "items"}`
      : "";
    if (
      !window.confirm(
        `Delete “${selectedNode.text}”${detail}? Managed files will remain available in Resources.`,
      )
    ) {
      return;
    }
    updateNodes((items) => removeNodeFromTree(items, selectedNode.id).items);
    setSelectedNodeId("");
  };

  const moveSelectedNode = (offset) => {
    if (!selectedNode) return;
    updateNodes((items) => reorderNode(items, selectedNode.id, offset));
  };

  const moveNode = (sourceId, targetId, position = "inside") => {
    if (!sourceId) return;
    updateNodes((items) =>
      position === "inside"
        ? moveNodeToParent(items, sourceId, targetId)
        : moveNodeRelative(items, sourceId, targetId, position),
    );
    if (position === "inside") expandNode(targetId);
    setSelectedNodeId(sourceId);
    setDraggedNodeId("");
    setDragOverId("");
    setDragPosition("inside");
  };

  const attachResourceAsChild = (parentId, resource) => {
    if (!resource) return;
    const child = resourceChild(resource);
    if (parentId) {
      updateNode(parentId, (node) => ({
        ...node,
        children: [...(node.children ?? []), child],
      }));
      expandNode(parentId);
    } else {
      updateNodes((items) => [...items, child]);
    }
    setSelectedNodeId(child.id);
  };

  const uploadFiles = async (parentId, files) => {
    if (!files.length) return;
    setUploading(true);
    let uploadedCount = 0;
    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("displayName", file.name);
        const resource = await apiRequest("/admin/resources", {
          method: "POST",
          token: adminToken,
          body: formData,
        });
        setResources((items) => [...items, resource]);
        attachResourceAsChild(parentId, resource);
        uploadedCount += 1;
      }
      setMessage({
        type: "success",
        text: `${uploadedCount} ${uploadedCount === 1 ? "file was" : "files were"} uploaded as ${uploadedCount === 1 ? "a child" : "children"}. Save the catalogue to publish the hierarchy.`,
      });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setUploading(false);
    }
  };

  const replaceReferenceResource = async (reference, file) => {
    if (!selectedNode || !file) return;
    const resource = resources.find(
      (item) =>
        item.key === reference.resourceKey || item.url === reference.url,
    );
    if (!resource) return;

    const formData = new FormData();
    formData.append("file", file);
    formData.append("displayName", file.name);
    setUploading(true);
    try {
      const updated = await apiRequest(
        `/admin/resources/${encodeURIComponent(resource.key)}`,
        { method: "PUT", token: adminToken, body: formData },
      );
      setResources((items) =>
        items.map((item) => (item.key === updated.key ? updated : item)),
      );
      updateNode(selectedNode.id, (node) => ({
        ...node,
        references: (node.references ?? []).map((item) =>
          item.id === reference.id
            ? {
                ...item,
                type: resourceType(updated),
                url: updated.url,
                resourceKey: updated.key,
              }
            : item,
        ),
      }));
      setMessage({
        type: "success",
        text: `The managed file was replaced. Its public URL is unchanged and it is now version ${updated.version}.`,
      });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setUploading(false);
    }
  };

  const deleteDocument = async (resource) => {
    if (
      !window.confirm(
        `Permanently delete "${resource.displayName}"? This immediately removes the file and all its references from saved site content and reset data. This cannot be undone.`,
      )
    )
      return;
    setUploading(true);
    try {
      const result = await apiRequest(
        `/admin/resources/${encodeURIComponent(resource.key)}`,
        {
          method: "DELETE",
          token: adminToken,
        },
      );
      preserveDraft.current = true;
      applyContent({ ...result.content, teams });
      setDraft((current) =>
        removeDocumentReferences(current, resource.key, result.urls),
      );
      setResources((items) =>
        items.filter((item) => item.key !== resource.key),
      );
      setSelectedResourceKey("");
      setMessage({
        type: "success",
        text: "Document deleted and its references removed. Other unsaved catalogue edits are preserved.",
      });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setUploading(false);
    }
  };

  const saveCatalogue = async () => {
    if (!draft?.title?.trim()) {
      setMessage({
        type: "error",
        text: "The software page title is required.",
      });
      return;
    }
    const untitled = findUntitledNode(nodes);
    if (untitled) {
      setSelectedNodeId(untitled.id);
      setMessage({
        type: "error",
        text: "Every item in the software hierarchy requires a title.",
      });
      return;
    }

    setSaving(true);
    try {
      await setServices((items) =>
        items.map((service) =>
          service.slug === "software-support" ? draft : service,
        ),
      );
      setMessage({
        type: "success",
        text: "Software catalogue saved successfully.",
      });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setSaving(false);
    }
  };

  if (!draft) {
    return (
      <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        The software-support service is missing. Restore the default Services
        content before using this manager.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              Software Manager
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Build a consistent software hierarchy with unlimited child levels
              and managed documents at any level.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPreviewing(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-cicBlue hover:text-cicBlue"
            >
              <Eye className="h-4 w-4" /> Preview
            </button>
            <button
              type="button"
              onClick={saveCatalogue}
              disabled={saving || uploading}
              className="inline-flex items-center gap-2 rounded-xl bg-cicBlue px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving…" : "Save catalogue"}
            </button>
          </div>
        </div>
      </section>

      <details className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <summary className="cursor-pointer text-lg font-bold text-slate-900">
          Page settings
        </summary>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {[
            ["title", "Page title"],
            ["eyebrow", "Eyebrow"],
            ["description", "Card description"],
            ["summary", "Page summary"],
          ].map(([field, label]) => (
            <label
              key={field}
              className="grid gap-2 text-sm font-medium text-slate-700"
            >
              {label}
              <textarea
                rows={field === "summary" ? 3 : 2}
                value={draft[field] ?? ""}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [field]: event.target.value,
                  }))
                }
                className={inputClass()}
              />
            </label>
          ))}
          <label className="grid gap-2 text-sm font-medium text-slate-700 md:col-span-2">
            Important notes, one per line
            <textarea
              rows="4"
              value={(draft.importantNotes ?? [])
                .map((note) => (typeof note === "string" ? note : note.text))
                .join("\n")}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  importantNotes: event.target.value
                    .split(/\r?\n/)
                    .map((item) => item.trim())
                    .filter(Boolean),
                }))
              }
              className={inputClass()}
            />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700 md:col-span-2">
            General instructions, one per line
            <textarea
              rows="4"
              value={(draft.instructions?.[0]?.items ?? [])
                .map((item) => (typeof item === "string" ? item : item.text))
                .join("\n")}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  instructions: [
                    {
                      ...(current.instructions?.[0] ?? {
                        title: "How To Proceed",
                      }),
                      items: event.target.value
                        .split(/\r?\n/)
                        .map((item) => item.trim())
                        .filter(Boolean),
                    },
                    ...(current.instructions ?? []).slice(1),
                  ],
                }))
              }
              className={inputClass()}
            />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700 md:col-span-2">
            Software repository URL
            <input
              value={
                draft.documents?.find(
                  (item) => item.title === "Software Repository",
                )?.fallbackUrl ?? ""
              }
              onChange={(event) =>
                setDraft((current) => {
                  const documents = [...(current.documents ?? [])];
                  const index = documents.findIndex(
                    (item) => item.title === "Software Repository",
                  );
                  const repository = {
                    ...(index >= 0
                      ? documents[index]
                      : {
                          title: "Software Repository",
                          description:
                            "Repository route used for selected institute software workflows.",
                          kind: "Open site",
                        }),
                    fallbackUrl: event.target.value,
                  };
                  if (index >= 0) documents[index] = repository;
                  else documents.push(repository);
                  return { ...current, documents };
                })
              }
              className={inputClass()}
            />
          </label>
          {[
            ["name", "Support unit"],
            ["role", "Support role"],
            ["email", "Email"],
            ["phone", "Phone"],
          ].map(([field, label]) => (
            <label
              key={field}
              className="grid gap-2 text-sm font-medium text-slate-700"
            >
              {label}
              <input
                value={draft.contact?.[field] ?? ""}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    contact: {
                      ...(current.contact ?? {}),
                      [field]: event.target.value,
                    },
                  }))
                }
                className={inputClass()}
              />
            </label>
          ))}
          <label className="grid gap-2 text-sm font-medium text-slate-700 md:col-span-2">
            Contact note
            <textarea
              rows="2"
              value={draft.contact?.note ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  contact: {
                    ...(current.contact ?? {}),
                    note: event.target.value,
                  },
                }))
              }
              className={inputClass()}
            />
          </label>
        </div>
      </details>

      <div className="grid gap-6 xl:grid-cols-[0.9fr_1.4fr]">
        <section className="rounded-3xl border border-slate-200 bg-slate-50 p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-900">Catalogue hierarchy</h3>
              <p className="mt-1 text-xs text-slate-500">
                Drop near an item’s top or bottom edge to reorder it. Drop in
                the centre to nest it. Files dropped on an item become children.
              </p>
            </div>
            <button
              type="button"
              onClick={addRootNode}
              className="inline-flex items-center gap-1 rounded-lg bg-cicBlue px-3 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add top level
            </button>
          </div>

          <label className="relative mt-4 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Search the complete hierarchy"
              className={inputClass("w-full pl-9")}
            />
          </label>

          <div
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes("Files")) {
                event.preventDefault();
                setDragOverId("root");
              }
            }}
            onDrop={(event) => {
              if (event.dataTransfer.files.length) return;
              event.preventDefault();
              moveNode(
                draggedNodeId || event.dataTransfer.getData("text/plain"),
                null,
              );
            }}
            className={`mt-4 rounded-xl border p-2 transition ${
              dragOverId === "root"
                ? "border-cicBlue bg-blue-50"
                : "border-slate-200 bg-white"
            }`}
          >
            <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Top level
            </p>
            <div className="max-h-[720px] space-y-1 overflow-y-auto">
              {visibleNodes.map((node) => (
                <TreeNode
                  key={node.id}
                  node={node}
                  depth={0}
                  selectedId={selectedNodeId}
                  expandedIds={expandedIds}
                  searchActive={Boolean(searchText.trim())}
                  draggedNodeId={draggedNodeId}
                  dragOverId={dragOverId}
                  dragPosition={dragPosition}
                  onSelect={setSelectedNodeId}
                  onToggle={(nodeId) =>
                    setExpandedIds((current) => {
                      const next = new Set(current);
                      if (next.has(nodeId)) next.delete(nodeId);
                      else next.add(nodeId);
                      return next;
                    })
                  }
                  onDragStart={setDraggedNodeId}
                  onDragEnd={() => {
                    setDraggedNodeId("");
                    setDragOverId("");
                    setDragPosition("inside");
                  }}
                  onNodeDrop={moveNode}
                  onFileDrop={uploadFiles}
                  onDragOverNode={(nodeId, position) => {
                    setDragOverId(nodeId);
                    setDragPosition(position);
                  }}
                />
              ))}
              {!visibleNodes.length ? (
                <p className="px-3 py-8 text-center text-sm text-slate-500">
                  {searchText
                    ? "No hierarchy items match your search."
                    : "No software items have been added."}
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-4">
            <DropZone
              compact
              disabled={uploading}
              label={
                uploading
                  ? "Uploading…"
                  : "Drop files here to add them at the top level"
              }
              onFiles={(files) => uploadFiles(null, files)}
            />
          </div>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          {!selectedNode ? (
            <div className="flex min-h-80 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-6 text-center">
              <FolderTree className="h-9 w-9 text-slate-300" />
              <p className="mt-3 font-semibold text-slate-700">
                Select any item in the hierarchy
              </p>
              <p className="mt-1 max-w-md text-sm text-slate-500">
                Every level uses the same controls for children, descriptions,
                links, and managed files.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-cicBlue">
                    Selected hierarchy item
                  </p>
                  <h3 className="mt-1 text-xl font-bold text-slate-900">
                    {selectedNode.text || "Untitled item"}
                  </h3>
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={saveCatalogue}
                    disabled={saving || uploading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cicBlue px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                  <button
                    type="button"
                    onClick={() => moveSelectedNode(-1)}
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:border-cicBlue hover:text-cicBlue"
                    title="Move before sibling"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveSelectedNode(1)}
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:border-cicBlue hover:text-cicBlue"
                    title="Move after sibling"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={duplicateSelectedNode}
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:border-cicBlue hover:text-cicBlue"
                    title="Duplicate this item and all children"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={deleteSelectedNode}
                    className="rounded-lg border border-red-100 p-2 text-red-700 hover:bg-red-50"
                    title="Delete this item"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium md:col-span-2">
                  Item title
                  <input
                    value={selectedNode.text}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        text: event.target.value,
                      }))
                    }
                    placeholder="For example, SolidWorks 2026 SP03"
                    className={inputClass()}
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Version or release label
                  <input
                    value={selectedNode.version ?? ""}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        version: event.target.value,
                      }))
                    }
                    placeholder="Optional"
                    className={inputClass()}
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Platform
                  <select
                    value={selectedNode.platform ?? ""}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        platform: event.target.value,
                      }))
                    }
                    className={inputClass()}
                  >
                    {["", "Windows", "Linux", "macOS", "Web", "Multiple"].map(
                      (item) => (
                        <option key={item || "none"} value={item}>
                          {item || "No platform badge"}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Publication status
                  <select
                    value={selectedNode.status}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        status: event.target.value,
                      }))
                    }
                    className={inputClass()}
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </label>
                <div className="flex items-end">
                  <span className="rounded-xl bg-slate-100 px-3 py-2.5 text-sm text-slate-600">
                    {selectedNode.children?.length ?? 0} direct children ·{" "}
                    {countDescendants(selectedNode)} total descendants
                  </span>
                </div>
                <label className="grid gap-1 text-sm font-medium md:col-span-2">
                  Description
                  <textarea
                    rows="4"
                    value={selectedNode.moreText ?? ""}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        moreText: event.target.value,
                      }))
                    }
                    className={inputClass()}
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium md:col-span-2">
                  Notes or restrictions, one per line
                  <textarea
                    rows="3"
                    value={(selectedNode.moreItems ?? []).join("\n")}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        moreItems: event.target.value
                          .split(/\r?\n/)
                          .map((item) => item.trim())
                          .filter(Boolean),
                      }))
                    }
                    className={inputClass()}
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium md:col-span-2">
                  Information panel title
                  <input
                    value={selectedNode.modal?.title ?? ""}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        modal: {
                          ...(node.modal ?? {}),
                          title: event.target.value,
                          items: node.modal?.items ?? [],
                        },
                      }))
                    }
                    placeholder="Optional details panel heading"
                    className={inputClass()}
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium md:col-span-2">
                  Information panel items, one per line
                  <textarea
                    rows="3"
                    value={(selectedNode.modal?.items ?? []).join("\n")}
                    onChange={(event) =>
                      updateNode(selectedNode.id, (node) => ({
                        ...node,
                        modal: {
                          ...(node.modal ?? {}),
                          title: node.modal?.title || node.text,
                          items: event.target.value
                            .split(/\r?\n/)
                            .map((item) => item.trim())
                            .filter(Boolean),
                        },
                      }))
                    }
                    className={inputClass()}
                  />
                </label>
              </div>

              <div className="mt-7 rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-bold text-slate-900">
                      Add children at this level
                    </h4>
                    <p className="mt-1 text-xs text-slate-500">
                      Child items use these same controls, so the hierarchy can
                      continue to any depth.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={addChildNode}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cicBlue px-3 py-2 text-xs font-semibold text-white"
                    >
                      <FolderPlus className="h-3.5 w-3.5" /> Add child item
                    </button>
                    <button
                      type="button"
                      onClick={addLinkChild}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-cicBlue"
                    >
                      <Link2 className="h-3.5 w-3.5" /> Add link child
                    </button>
                  </div>
                </div>

                <div className="mt-4">
                  <DropZone
                    disabled={uploading}
                    label={
                      uploading
                        ? "Uploading managed file…"
                        : `Drop files here to add them beneath “${selectedNode.text}”`
                    }
                    onFiles={(files) => uploadFiles(selectedNode.id, files)}
                  />
                </div>

                <div className="mt-4 grid gap-2 md:grid-cols-[1fr_1fr_auto]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={resourceSearch}
                      onChange={(event) =>
                        setResourceSearch(event.target.value)
                      }
                      placeholder="Filter existing resources"
                      className={inputClass("w-full pl-9")}
                    />
                  </div>
                  <select
                    value={selectedResourceKey}
                    onChange={(event) =>
                      setSelectedResourceKey(event.target.value)
                    }
                    className={inputClass()}
                  >
                    <option value="">
                      Select an existing managed resource
                    </option>
                    {filteredResources.map((resource) => (
                      <option key={resource.key} value={resource.key}>
                        {resource.displayName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedResourceKey}
                    onClick={() => {
                      const resource = resources.find(
                        (item) => item.key === selectedResourceKey,
                      );
                      attachResourceAsChild(selectedNode.id, resource);
                      setSelectedResourceKey("");
                    }}
                    className="rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-semibold text-cicBlue disabled:opacity-40"
                  >
                    Add as child
                  </button>
                </div>
              </div>

              <div className="mt-7">
                <div>
                  <h4 className="font-bold text-slate-900">
                    Resource attached to this item
                  </h4>
                  <p className="mt-1 text-xs text-slate-500">
                    File replacements retain the same public URL. Detaching a
                    reference does not delete its managed file.
                  </p>
                </div>

                <div className="mt-3 space-y-3">
                  {(selectedNode.references ?? []).map((reference) => {
                    const managedResource = resources.find(
                      (item) =>
                        item.key === reference.resourceKey ||
                        item.url === reference.url,
                    );
                    return (
                      <div
                        key={reference.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50 p-4"
                      >
                        <div className="grid gap-3 md:grid-cols-[180px_1fr]">
                          <label className="grid gap-1 text-sm font-medium">
                            Resource type
                            <select
                              value={reference.type ?? "link"}
                              onChange={(event) =>
                                updateNode(selectedNode.id, (node) => ({
                                  ...node,
                                  references: (node.references ?? []).map(
                                    (item) =>
                                      item.id === reference.id
                                        ? { ...item, type: event.target.value }
                                        : item,
                                  ),
                                }))
                              }
                              className={inputClass()}
                            >
                              <option value="pdf">Managed PDF</option>
                              <option value="image">Image</option>
                              <option value="link">
                                External link or file
                              </option>
                              <option value="html">HTML reference</option>
                            </select>
                          </label>
                          <label className="grid gap-1 text-sm font-medium">
                            URL
                            <input
                              value={reference.url ?? ""}
                              onChange={(event) =>
                                updateNode(selectedNode.id, (node) => ({
                                  ...node,
                                  references: (node.references ?? []).map(
                                    (item) =>
                                      item.id === reference.id
                                        ? {
                                            ...item,
                                            url: event.target.value,
                                            resourceKey: "",
                                          }
                                        : item,
                                  ),
                                }))
                              }
                              className={inputClass()}
                            />
                          </label>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {managedResource ? (
                            <>
                              <span className="text-xs text-slate-500">
                                {managedResource.displayName} · version{" "}
                                {managedResource.version}
                              </span>
                              {managedResource.key.startsWith(
                                "resources.softwaresupport.",
                              ) ? (
                                <button
                                  type="button"
                                  disabled={uploading || saving}
                                  onClick={() =>
                                    deleteDocument(managedResource)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" /> Delete
                                  document
                                </button>
                              ) : null}
                              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                                <Save className="h-3.5 w-3.5" /> Replace file
                                <input
                                  type="file"
                                  className="sr-only"
                                  disabled={uploading}
                                  accept={`.${managedResource.displayName.split(".").pop()}`}
                                  onChange={(event) => {
                                    replaceReferenceResource(
                                      reference,
                                      event.target.files?.[0],
                                    );
                                    event.target.value = "";
                                  }}
                                />
                              </label>
                            </>
                          ) : (
                            <span className="text-xs text-slate-500">
                              This is an external or manually entered resource.
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              updateNode(selectedNode.id, (node) => ({
                                ...node,
                                references: (node.references ?? []).filter(
                                  (item) => item.id !== reference.id,
                                ),
                              }))
                            }
                            className="ml-auto inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            <X className="h-3.5 w-3.5" /> Detach
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {!selectedNode.references?.length ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                      This item is a grouping node. Add a file or link child
                      above, or select one of its document children to manage
                      the attached resource.
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {previewing ? (
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950/70 p-4 md:p-8">
          <div className="mx-auto max-w-[1640px] overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-5 py-3">
              <div>
                <p className="font-bold text-slate-900">
                  Software page preview
                </p>
                <p className="text-xs text-slate-500">
                  Includes drafts so they can be reviewed before publishing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewing(false)}
                className="rounded-lg border p-2"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ServiceDetailLayout service={draft} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
