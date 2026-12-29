"""
RAG 评测 CLI 入口

使用方法：

  # 1. 基础评测（通用 RAG，使用示例数据集）
  python tests/rag_eval/run_eval.py

  # 2. 评测 PDF 链路（启用 PDF 专项指标）
  python tests/rag_eval/run_eval.py --pdf

  # 3. 指定数据集和输出路径
  python tests/rag_eval/run_eval.py --dataset tests/rag_eval/dataset/my_dataset.json --output results/

  # 4. 只评测某类样本（text/table/chart/ocr/mixed）
  python tests/rag_eval/run_eval.py --type table --pdf

  # 5. 使用自定义 doc_id 限定 PDF 检索范围
  python tests/rag_eval/run_eval.py --pdf --doc-id "your-doc-uuid"
"""
from __future__ import annotations

import asyncio
import logging
import sys
import argparse
from pathlib import Path

# 确保项目根目录在 sys.path 中
project_root = Path(__file__).resolve().parent.parent.parent
if str(project_root) not in sys.path:
    sys.path.insert(0, str(project_root))

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger(__name__)


async def main():
    parser = argparse.ArgumentParser(
        description="RAG 评测框架 — 三层自动化评测",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--dataset", "-d",
        type=str,
        default="tests/rag_eval/dataset/sample_dataset.json",
        help="黄金数据集 JSON 路径（默认：示例数据集）",
    )
    parser.add_argument(
        "--output", "-o",
        type=str,
        default="tests/rag_eval/results/",
        help="评测结果输出目录（默认：tests/rag_eval/results/）",
    )
    parser.add_argument(
        "--pdf",
        action="store_true",
        help="启用 PDF 专项评测指标（chunk_hit / page_accuracy / table / ocr / chart）",
    )
    parser.add_argument(
        "--fact",
        action="store_true",
        help="启用关键事实保留率评测（价格/时间/地点/政策/数量锚点）",
    )
    parser.add_argument("--full-rag", action="store_true", help="运行实际 RAG 子图和最终生成")
    parser.add_argument(
        "--query-type",
        choices=["micro", "macro", "mixed", "compressed"],
        default="mixed",
        help="通用 RAG Runner 的检索粒度：mixed=父+叶子，compressed/macro=只留折叠父节点",
    )
    parser.add_argument(
        "--type",
        choices=["text", "table", "chart", "ocr", "mixed"],
        default=None,
        help="只评测指定类型的样本",
    )
    parser.add_argument(
        "--doc-id",
        type=str,
        default=None,
        help="PDF 评测时限定检索的 doc_id（不指定则搜全库）",
    )
    parser.add_argument(
        "--concurrency", "-c",
        type=int,
        default=3,
        help="并发评测样本数（默认 3，太高会触发 API 限流）",
    )
    parser.add_argument(
        "--no-run",
        action="store_true",
        help="跳过 RAG 运行，仅对已有 actual_answer 和 retrieved_chunks 的数据重新计算指标",
    )
    args = parser.parse_args()

    # ---- 加载数据集 --------------------------------------------------
    from tests.rag_eval.schema import EvalDataset
    logger.info(f"加载数据集: {args.dataset}")
    dataset = EvalDataset.from_json(args.dataset)
    logger.info(f"共 {len(dataset)} 条样本")

    # 按类型过滤
    if args.type:
        dataset = dataset.filter_by_type(args.type)
        logger.info(f"过滤后剩余 {len(dataset)} 条 [{args.type}] 类型样本")

    if len(dataset) == 0:
        logger.warning("数据集为空，退出")
        return

    # ---- 选择 RAG Runner -------------------------------------------
    if args.no_run:
        logger.info("跳过 RAG 运行（--no-run 模式）")
        runner = _NoOpRunner()
    elif args.full_rag:
        from tests.rag_eval.evaluator import FullRAGRunner
        runner = FullRAGRunner(query_type=args.query_type)
    elif args.pdf:
        logger.info("使用 PDF RAG Runner")
        from tests.rag_eval.evaluator import PDFRAGRunner
        runner = PDFRAGRunner(top_k=8, doc_id=args.doc_id)
    else:
        logger.info(f"使用通用 Emei RAG Runner (query_type={args.query_type})")
        from tests.rag_eval.evaluator import EmeiRAGRunner
        runner = EmeiRAGRunner(top_k=8, query_type=args.query_type)

    # ---- 运行评测 ---------------------------------------------------
    from tests.rag_eval.evaluator import run_evaluation

    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    from datetime import datetime
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    json_path = output_dir / f"eval_{timestamp}.json"
    md_path = output_dir / f"eval_{timestamp}.md"

    result_dataset = await run_evaluation(
        dataset=dataset,
        rag_runner=runner,
        enable_pdf_metrics=args.pdf,
        enable_fact_metrics=args.fact,
        max_concurrent=args.concurrency,
        save_path=str(json_path),
    )

    # ---- 生成报告 ---------------------------------------------------
    from tests.rag_eval.report import RAGEvalReport
    report = RAGEvalReport(result_dataset)
    report.print_console_report()
    report.save_markdown(md_path)

    logger.info(f"\n结果文件：\n  JSON: {json_path}\n  Markdown: {md_path}")


class _NoOpRunner:
    preserves_judgments = True
    """跳过 RAG 运行的占位 Runner（已有 actual_answer 时使用）"""
    async def run(self, question: str):
        return "", []


if __name__ == "__main__":
    asyncio.run(main())
