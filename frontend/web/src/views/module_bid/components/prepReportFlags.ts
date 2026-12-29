/**
 * 「解析结果」弹窗功能入口开关。
 *
 * 2026-12-09 拍板：界面只留写作清单（施工图文档流），人工核对改为在成品文档上直接修正；
 * 复核视图与旧版报告入口随之关闭。后端 /bid/prep-report 五接口、复核确认链路（bid_review_confirmation）
 * 与 BidLegacyReportView 组件全部保留（休眠），是否彻底移除待 M2 实施设计文档定夺。
 * 需要临时恢复入口时改回 true 即可。
 */
export const PREP_REPORT_REVIEW_ENTRIES = false;
