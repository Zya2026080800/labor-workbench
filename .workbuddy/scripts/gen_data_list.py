# -*- coding: utf-8 -*-
import os
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

wb = openpyxl.Workbook()
HF = Font(bold=True, color="FFFFFF")
HFILL = PatternFill("solid", fgColor="2F5597")
SIM = PatternFill("solid", fgColor="FFF2CC")
REAL = PatternFill("solid", fgColor="E2F0D9")
MISS = PatternFill("solid", fgColor="FCE4D6")
thin = Side(style="thin", color="BFBFBF")
BD = Border(left=thin, right=thin, top=thin, bottom=thin)

R = "E:/办公/华创劳务/隆源城项目/"

def mk(ws, headers, rows, widths, mark_col=None):
    ws.append(headers)
    for c in ws[1]:
        c.font = HF
        c.fill = HFILL
        c.alignment = Alignment(vertical="center", wrap_text=True)
        c.border = BD
    for r in rows:
        ws.append(r)
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.alignment = Alignment(vertical="top", wrap_text=True)
            c.border = BD
            if mark_col is not None:
                v = str(row[mark_col].value)
                if "模拟" in v:
                    c.fill = SIM
                elif "真实" in v:
                    c.fill = REAL
                elif "待补" in v:
                    c.fill = MISS
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    ws.row_dimensions[1].height = 30
    ws.sheet_view.showGridLines = False

ws = wb.active
ws.title = "清单总表"
rows = [
    [1, "项目/合同", "project, contract", "真实", R + "23.（陕西华创科新建筑工程有限公司 8674247.38元）隆源城主体结构（1#、2#、6#、19#及附属地下车库）模板工程劳务分包.pdf", "合同额8,674,247.38元；1份", "code,name,contract_amount,tax_mode,start_date,end_date", "OCR识别合同首页与金额页，人工确认", "实施顾问+经营", "S3", "待验收", "计税方式按项目设为一般计税9%"],
    [2, "组织树", "org", "模拟", "无源文件", "3层示例", "id,name,parent_id,type,path", "集团→陕西华创→隆源城项目部", "实施顾问", "S1", "待验收", "用户提供真实架构后替换"],
    [3, "员工花名册", "employee_pool", "真实", R + "上报陕建资料/02-花名册.xls", "134行/份；3个副本", "name,sex,id_card,age,origin,skill,entry_date,address,phone,exit_date", "表头映射后导入；身份证加密", "劳资员", "S4", "待验收", "源表含身份证号与手机号，展示脱敏"],
    [4, "员工花名册(年度)", "employee_pool", "真实", R + "员工入职资料/2024年度花名册/2024年度隆源城项目员工花名册.xlsx", "约89MB，含身份证目录", "同上", "大文件分批读取，去重合并", "劳资员", "S4", "待验收", "与02-花名册按身份证去重"],
    [5, "身份证影像", "employee_id_scan", "真实", R + "员工入职资料/2024年度花名册/…身份证复印件/（jpg/png/pdf）", "约150份", "employee_id,file_hash,page,ocr_text,confidence", "扫描件OCR识别姓名/证件号，人工确认", "劳资员", "S4", "待验收", "证件照禁止随报表导出"],
    [6, "用工协议", "employee_project", "真实", R + "员工入职资料/2024年员工用工协议/", "82份PDF", "employee_id,project_id,team_id,labor_contract_no", "按姓名匹配员工库；匹配不上转待建档", "劳资员", "S2", "待验收", "不自动新建员工"],
    [7, "考勤", "labor_attendance", "真实", R + "上报陕建资料/农民工代发工资表-晶鑫晟鼎/01-考勤表.xls", "110行×35列；4个月", "worker,date,days,overtime", "按1-31日勾选列转行；手写勾选强制确认", "劳资员", "S2", "待验收", "另有考勤扫描PDF19份用于手写样张"],
    [8, "工资表", "labor_payroll", "真实", R + "上报陕建资料/03-工资表/2024年6-9月份工资表.xlsx", "85行×4个月", "name,skill,bank_card,id_card,phone,days,gross,deduction,net,signature", "逐格确认；应发-扣除=实发校验", "劳资员+财务", "S3", "待验收", "本人签字列为空时转人工"],
    [9, "工资代发", "wage_special_account", "真实+模拟", R + "收支台账/2024年6-9月份工资代发资料/建行代发6-9月份工资表.xls", "4个月代发流水", "period,payment_out,source_file", "代发流水真实；期初余额与保证金模拟", "财务", "S3", "待验收", "余额/保证金标SIMULATED"],
    [10, "报量/工程量", "measure_bill, measure_bill_item, wbs", "真实", R + "收支台账/工程量确认单.xlsx；工程量明细.xlsx", "24行+84行", "position,type,unit,quantity,unit_price,amount", "部位/支模类型/工程量映射；挂WBS", "预算员", "S2", "待验收", "工程量明细按楼层×分项"],
    [11, "月度进度", "measure_bill", "真实", R + "华创木工三清/【2024年01月】…月进度汇总表.xlsx", "7个月", "period,team,quantity,amount", "三清月进度作为报量候选", "预算员", "S2", "待验收", "用于报量单模板"],
    [12, "结算单", "settlement", "真实", R + "华创木工已办理结算单/*.pdf", "14份", "settlement_no,period,gross,deduction,net", "OCR识别金额页，人工确认", "财务", "S3", "待验收", "含手写签字页"],
    [13, "结算明细", "settlement", "真实", R + "收支台账/隆源城1#、2#、6#、商业及附属车库木工班组结算明细.xlsx", "约12MB", "item,quantity,price,amount", "表格直接导入", "预算员", "S3", "待验收", "与结算单PDF核对"],
    [14, "目标成本", "project_target, target_breakdown", "真实", R + "定标报告/定标报告-成本测算表.xlsx", "36行；含汇总/目标/材料/定标4表", "wbs,measure,plan_qty,unit_price,amount,tax_amount", "按分部分项映射到WBS", "预算员", "S3", "待验收", "人工费模板面积200592.5㎡"],
    [15, "材料采购", "material_purchase", "真实", R + "材料台账/隆源城劳务材料采购明细.xlsx", "80行", "date,supplier,category,material,spec,unit,qty,price,amount", "表格直接导入", "材料员", "S3", "待验收", "金额单位为万元，需换算"],
    [16, "材料票据", "material_purchase", "真实", R + "材料台账/11月份材料费合计53684.pdf 等5份", "5份", "supplier,amount,invoice_no", "OCR识别票据", "材料员", "S3", "待验收", "用于采购入库单样张"],
    [17, "回款", "receipt", "模拟", "无源文件", "6期示例", "date,amount,method,settlement_id", "按合同额与结算单生成", "财务", "S3", "待验收", "提供银行流水后替换"],
    [18, "付款", "payment", "模拟", "无源文件", "按工资/材料/分包生成", "payee,amount,date,type", "按已导入成本生成对应付款", "财务", "S3", "待验收", "提供付款台账后替换"],
    [19, "发票", "invoice", "待补", "目录内仅有超市/餐饮发票，非工程发票", "2~3份", "invoice_no,date,amount,tax", "生成模拟工程发票并标SIMULATED", "财务", "S3", "待验收", "需用户补真实工程发票"],
    [20, "机械成本", "machine_cost", "模拟", "无台班记录", "按塔吊指挥工资推算", "machine,type,shift,price", "生成示例台班", "材料员", "S3", "待验收", "提供台班记录后替换"],
    [21, "利润快照", "profit_snapshot", "模拟", "依赖完整收入成本链", "按月生成", "period,revenue,cost,gross,net", "由模拟收入成本计算", "财务", "S3", "待验收", "真实数据补齐后重算"],
    [22, "现金流三表", "cashflow_plan, cashflow_actual, cashflow_forecast", "模拟", "依赖回款付款", "按月生成", "period,inflow,outflow,net", "由模拟收付款生成", "财务", "S3", "待验收", "同上"],
    [23, "工资专户余额/保证金", "wage_special_account", "模拟", "仅有代发清单，无余额对账单", "期初+保证金示例", "opening_balance,guarantee_balance", "生成示例余额", "财务", "S3", "待验收", "提供专户对账单后替换"],
    [24, "用户与角色", "sys_user, sys_role 等", "模拟", "无人员权限清单", "11基线角色+示例账号", "username,role_id,scope", "按权限方案初始化", "系统管理员", "S4", "待验收", "用户确认名单后替换"],
]
mk(ws, ["序号", "数据域", "目标表", "来源类型", "源文件路径", "规模", "关键字段", "映射/生成规则", "责任人", "脱敏等级", "验收状态", "备注"], rows, [6, 14, 28, 10, 58, 22, 34, 32, 14, 10, 10, 34], 3)

ws2 = wb.create_sheet("真实样张")
rows2 = [
    [1, "合同", "23.（…）隆源城主体结构…模板工程劳务分包.pdf", "2~3", "定标报告/下PDF补充", "否", "真实", "合同结构识别/金额抽取"],
    [2, "报量单", "华创木工三清/【2024年01月】…月进度汇总表.xlsx", "3", "工程量确认单.xlsx补充", "否", "真实", "表格结构识别"],
    [3, "结算单", "华创木工已办理结算单/2023年11月…1580750.25元）.pdf", "3", "另选2024年7月/9月", "是（手写签字）", "真实", "金额页+签字页"],
    [4, "发票", "无真实工程发票", "2~3", "需用户补齐", "否", "待补", "目录内餐饮/超市发票不可冒充"],
    [5, "考勤表", "收支台账/…/考勤扫描件/3月份考勤.pdf", "3", "01-考勤表.xls作结构参考", "是（手写勾选）", "真实", "手写体评测主样张"],
    [6, "工资表", "上报陕建资料/03-工资表/2024年6-9月份工资表.xlsx", "3", "工资表-财务/含签字列", "是（手写签字）", "真实", "逐格确认"],
    [7, "采购/入库", "材料台账/11月份材料费合计53684.pdf", "3", "材料采购明细.xlsx作结构参考", "否", "真实", "票据OCR"],
    [8, "身份证", "员工入职资料/…/6#楼工人身份证复印件/", "3", "jpg/png/pdf混合", "否", "真实", "S4证件识别，人工确认"],
    [9, "手写评测集", "考勤扫描件+工资表签字页", ">=20", "用于T34阈值测试", "是", "真实", "手写数字>=85%、姓名>=70%"],
]
mk(ws2, ["序号", "单据类型", "样张文件路径", "份数", "补充来源", "含手写", "状态", "用途"], rows2, [6, 14, 62, 8, 32, 16, 10, 34], 6)

ws3 = wb.create_sheet("模拟数据")
rows3 = [
    [1, "org", "集团→陕西华创→隆源城项目部 3层示例", "按组织层级规则生成", "用户提供真实组织架构", "实施顾问", "是", "低"],
    [2, "receipt", "6期回款流水", "按合同额8,674,247.38元与结算单分摊", "提供银行回款流水", "财务", "是", "中"],
    [3, "payment", "工资/材料/分包对应付款", "按已导入成本生成", "提供付款台账", "财务", "是", "中"],
    [4, "invoice", "工程发票记录", "按结算金额与税率生成", "提供真实工程发票2~3份", "财务", "是", "中"],
    [5, "machine_cost", "塔吊/机械台班示例", "按塔吊指挥工资表推算", "提供台班记录", "材料员", "是", "低"],
    [6, "profit_snapshot", "月度利润快照", "由模拟收入成本计算", "真实收入成本补齐后重算", "财务", "是", "高"],
    [7, "cashflow_plan/actual/forecast", "现金流三表", "由模拟收付款生成", "真实收付款补齐后重算", "财务", "是", "高"],
    [8, "wage_special_account", "期初余额/保证金", "生成示例余额", "提供专户对账单", "财务", "是", "中"],
    [9, "sys_user/sys_role", "11基线角色+示例账号", "按权限方案生成", "确认用户名单与角色分配", "系统管理员", "是", "中"],
    [10, "…（全部业务表）", "data_source=SIMULATED 的记录", "由模拟导入器按import_batch_id写入", "对应真实文件到位后逐批替换", "实施顾问", "是（整批）", "—"],
]
mk(ws3, ["序号", "目标表", "模拟内容", "生成规则", "替换条件", "责任人", "可一键清除", "风险等级"], rows3, [6, 30, 38, 36, 34, 14, 14, 10])

ws4 = wb.create_sheet("字段映射")
rows4 = [
    ["employee_pool", "name", "姓名", "02-花名册.xls", "去空格；与身份证比对", "否"],
    ["employee_pool", "id_card", "身份证号码", "02-花名册.xls", "AES-256加密；展示后4位", "是(S4)"],
    ["employee_pool", "sex", "性别", "02-花名册.xls", "枚举归一", "否"],
    ["employee_pool", "phone", "联系方式", "02-花名册.xls", "S2，明文存储", "否"],
    ["employee_pool", "skill_level", "工种及级别", "02-花名册.xls", "木工/电工/塔吊指挥等归一", "否"],
    ["employee_pool", "first_entry_date", "入场时间", "02-花名册.xls", "2023.7.20 → 2023-07-20", "否"],
    ["employee_pool", "address", "家庭住址", "02-花名册.xls", "原样", "否"],
    ["employee_pool", "status", "退场时间", "02-花名册.xls", "有退场日期=退场", "否"],
    ["labor_payroll", "name", "姓名", "2024年6-9月份工资表.xlsx", "与员工库匹配", "否"],
    ["labor_payroll", "bank_card", "银行卡号", "2024年6-9月份工资表.xlsx", "AES-256加密；展示后4位", "是(S4)"],
    ["labor_payroll", "id_card", "身份证号", "2024年6-9月份工资表.xlsx", "AES-256加密", "是(S4)"],
    ["labor_payroll", "days", "出勤天数", "同上", "数值校验0~31", "否"],
    ["labor_payroll", "gross", "应发工资（元）", "同上", "数值", "否"],
    ["labor_payroll", "deduction", "扣除金额（元）", "同上", "数值", "否"],
    ["labor_payroll", "net", "实发工资（元）", "同上", "校验 gross-deduction=net", "否"],
    ["labor_payroll", "signature", "本人签字", "同上", "空值转人工", "否"],
    ["labor_attendance", "worker", "姓名", "01-考勤表.xls", "与员工库匹配", "否"],
    ["labor_attendance", "date", "1~31日列", "01-考勤表.xls", "列转行；√=出勤", "否"],
    ["measure_bill_item", "position", "部位", "工程量确认单.xlsx", "原样", "否"],
    ["measure_bill_item", "type", "支模类型", "工程量确认单.xlsx", "木模等归一", "否"],
    ["measure_bill_item", "quantity", "工程量", "工程量确认单.xlsx", "数值；挂WBS", "否"],
    ["measure_bill_item", "unit_price", "不含税单价", "工程量确认单.xlsx", "数值；按项目tax_mode计税", "否"],
    ["target_breakdown", "wbs", "分部分项", "定标报告-成本测算表.xlsx", "人工费/材料费/管理费等映射", "否"],
    ["target_breakdown", "plan_qty", "计划工程量", "同上", "模板面积200592.5㎡", "否"],
    ["target_breakdown", "amount", "金额", "同上", "含税合价另存", "否"],
    ["material_purchase", "date", "进料日期", "隆源城劳务材料采购明细.xlsx", "日期格式归一", "否"],
    ["material_purchase", "supplier", "供料单位", "同上", "原样", "否"],
    ["material_purchase", "material", "材料信息", "同上", "原样", "否"],
    ["material_purchase", "qty", "实收数量", "同上", "数值", "否"],
    ["material_purchase", "price", "含税单价", "同上", "数值", "否"],
    ["material_purchase", "amount", "金额(万元)", "同上", "×10000 转元", "否"],
]
mk(ws4, ["目标表", "目标字段", "源字段", "源文件", "转换规则", "脱敏要求"], rows4, [24, 22, 22, 44, 38, 14])

out = "D:/Users/34498/Desktop/LaborWorkbench/建筑劳务工作台_隆源城数据初始化清单_V3.0.xlsx"
wb.save(out)
print("SAVED", out, os.path.getsize(out), "bytes")
