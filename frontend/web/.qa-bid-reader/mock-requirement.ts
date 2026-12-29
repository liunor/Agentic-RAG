const chapters = Array.from({ length: 14 }, (_, index) => {
  const chapterId = `chapter-${index + 1}`;
  const sectionId = `${chapterId}-section`;
  const paragraphId = `${chapterId}-paragraph`;
  return [
    { node_id: chapterId, parent_node_id: "doc", node_type: "chapter", title_level: 1, ordinal: index * 3 + 1, text: `第 ${index + 1} 章 项目要求` },
    { node_id: sectionId, parent_node_id: chapterId, node_type: "section", title_level: 2, ordinal: index * 3 + 2, text: `${index + 1}.${index + 1} 响应与交付` },
    { node_id: paragraphId, parent_node_id: sectionId, node_type: "paragraph_group", ordinal: index * 3 + 3, text: `请投标人提交第 ${index + 1} 章对应的实施方案、人员配置和交付计划。该要求应逐条响应并提供可核验的证明材料。` },
  ];
}).flat();

const data = {
  latestSnapshot: async () => ({ data: { data: { snapshot_id: 7410 } } }),
  documentNodes: async () => ({ data: { data: { nodes: [
    { node_id: "doc", node_type: "document", ordinal: 0, text: "演示标书" },
    ...chapters,
  ] } } }),
  markers: async () => ({ data: { data: { markers: [
    { node_id: "chapter-1-paragraph", start: 0, end: 18, quote: "提交实施方案及人员配置", level: "critical" },
    { node_id: "chapter-8-paragraph", start: 0, end: 16, quote: "提供可核验的证明材料", level: "important" },
  ] } } }),
  workbenchItems: async () => ({ data: { data: [] } }),
  createManualItem: async (body: unknown) => ({ data: { data: { id: 999, body } } }),
};

export default data;
export type ChecklistItem = Record<string, unknown>;
