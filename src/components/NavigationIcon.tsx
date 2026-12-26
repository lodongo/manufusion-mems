import { Activity, BadgeCheck, BookOpen, Boxes, Briefcase, Building2, Calculator, CalendarDays, ChartNoAxesColumn, ClipboardCheck, ClipboardList, Clock3, Coins, Database, Factory, FileCheck, FileText, FolderOpen, GraduationCap, HardHat, HeartPulse, Landmark, LayoutDashboard, LockKeyhole, Mail, Network, Package, PackageCheck, PackagePlus, Receipt, Settings, ShieldCheck, ShoppingCart, SlidersHorizontal, Truck, UserRound, UserRoundPlus, Users, Wallet, Workflow, Wrench, type LucideIcon } from 'lucide-react';

// Stable semantic registry shared by every navigation surface. No permission or route decisions here.
type Tone = 'brand' | 'blue' | 'violet' | 'green' | 'amber' | 'teal';
type Entry = [LucideIcon, Tone];
const modules: Record<string, Entry> = {
 ADM:[ShieldCheck,'violet'], HRM:[Users,'blue'], FIN:[Landmark,'green'], PRC:[ShoppingCart,'amber'],
 INV:[WarehouseIcon(),'teal'], AST:[Building2,'blue'], MNT:[Wrench,'brand'], SAF:[HardHat,'amber'],
 DOC:[FileText,'violet'], MFG:[Factory,'teal'], PLN:[CalendarDays,'brand'], CST:[Calculator,'amber'],
 QLT:[BadgeCheck,'green'], PAY:[Wallet,'green'], SAL:[Receipt,'blue'], LOG:[Truck,'teal'],
 ORG:[Network,'violet'], CRM:[Users,'blue'], IT:[Database,'blue'], ESG:[HeartPulse,'green'],
};
function WarehouseIcon(): LucideIcon { return Boxes; }
const routes: Record<string, Entry> = {
 mnt_dashboard:[ChartNoAxesColumn,'brand'], mnt_workforce:[Clock3,'amber'], mnt:[Wrench,'brand'], mnt_setup:[Settings,'blue'],
 work_requests:[ClipboardCheck,'green'], work_orders:[ClipboardList,'blue'], mnt_preventive_maintenance:[CalendarDays,'teal'], maintenance_windows:[CalendarDays,'violet'],
 mnt_budgets:[Coins,'amber'], mnt_work_groups:[Users,'teal'], mnt_workflows:[Workflow,'violet'], mnt_task_validation:[FileCheck,'green'],
 pln_foundation:[SlidersHorizontal,'blue'], pln_masters:[Database,'teal'], pln_capacity:[Activity,'amber'], pln_planning:[CalendarDays,'brand'], pln_guide:[BookOpen,'violet'],
 mfg_foundation:[Factory,'teal'], fin_gl:[BookOpen,'green'], gl_accounts:[BookOpen,'green'], fin_cc:[Network,'blue'],
 fin_journal:[FileText,'violet'], fin_calendar:[CalendarDays,'blue'], fin_budget:[Wallet,'amber'], fin_tax:[Receipt,'amber'],
 fin_reports:[ChartNoAxesColumn,'green'], fin_setup:[Settings,'blue'], fin_ar:[PackagePlus,'teal'], fin_ap:[Receipt,'amber'],
 fin_assets:[Building2,'blue'], fin_funding:[Wallet,'green'], fin_approvals:[FileCheck,'green'], fin_transactions:[Workflow,'violet'],
 purchase_requirements:[ClipboardList,'blue'], material_catalog:[Package,'teal'], mnt_material_candidates:[PackagePlus,'brand'],
 service_catalog:[Briefcase,'violet'], asset_dictionary:[Building2,'blue'], procurement_vendors:[Users,'blue'],
 procurement_quotations:[Receipt,'amber'], procurement_agreements:[FileText,'violet'], procurement_srm:[BadgeCheck,'green'], service_terms:[FileText,'amber'], service_jobs:[ClipboardList,'blue'], supplier_performance:[ChartNoAxesColumn,'green'],
 procurement_requisitions:[ClipboardCheck,'teal'], procurement_orders:[ShoppingCart,'amber'], procurement_dashboard:[LayoutDashboard,'brand'],
 procurement_buyers:[Users,'blue'], warehouse_overview:[Boxes,'teal'], procurement_setup:[Settings,'blue'],
 inventory_requirements:[ClipboardList,'blue'], inventory_pending_pos:[Truck,'amber'], goods_issue:[PackageCheck,'teal'], stock_transfers:[Truck,'blue'], production_issue:[PackageCheck,'amber'], production_orders:[ClipboardList,'teal'],
 replenishment:[PackagePlus,'green'], inventory_on_hand:[Boxes,'teal'],
 saf_risk_assessments:[ShieldCheck,'amber'], saf_adoption:[ClipboardCheck,'green'], saf_permits:[FileCheck,'blue'], saf_loto:[LockKeyhole,'brand'], saf_configuration:[SlidersHorizontal,'violet'],
 doc_register:[FolderOpen,'violet'], doc_my_signatures:[FileCheck,'green'], doc_engineering:[Wrench,'blue'], doc_sds:[ShieldCheck,'amber'],
 doc_rca:[Activity,'brand'], doc_review:[ClipboardCheck,'green'], doc_knowledge:[BookOpen,'teal'], doc_forms:[ClipboardList,'blue'], doc_config:[Settings,'blue'],
 'hr/HR01':[UserRound,'blue'],'hr/HR02':[FolderOpen,'violet'],'hr/HR03':[BookOpen,'blue'],'hr/HR04':[Network,'violet'],
 'hr/HR05':[Briefcase,'amber'],'hr/HR06':[ClipboardList,'teal'],'hr/HR07':[ChartNoAxesColumn,'blue'],'hr/HR08':[Users,'teal'],
 'hr/HR09':[UserRoundPlus,'green'],'hr/HR10':[CalendarDays,'amber'],'hr/HR11':[Wallet,'green'],'hr/HR12':[Activity,'brand'],
 'hr/HR13':[GraduationCap,'violet'],'hr/HR14':[ShieldCheck,'amber'],'hr/HR15':[HeartPulse,'brand'],'hr/HR16':[Workflow,'teal'],
 'hr/HR17':[LockKeyhole,'violet'],'hr/HR18':[GraduationCap,'blue'],'hr/HR21':[Network,'violet'],'hr/HR19':[HeartPulse,'green'],'hr/HR20':[Coins,'green'],
 organization_admin:[ShieldCheck,'violet'],'organization_admin/users':[Users,'blue'],'organization_admin/roles':[LockKeyhole,'violet'],
 'organization_admin/modules':[Boxes,'teal'], mail:[Mail,'blue'], profile:[UserRound,'blue'], activity:[Activity,'brand'],
};
const semantics: Array<[RegExp,Entry]> = [
 [/overview|dashboard|analytics|report|performance|kpi/i,[LayoutDashboard,'brand']],
 [/work request|requisition|requirement/i,[ClipboardCheck,'green']],
 [/work order|task|checklist|inspection/i,[ClipboardList,'blue']],
 [/setup|setting|configuration|polic|rules|defaults/i,[Settings,'blue']],
 [/calendar|schedule|planning|window|absence|leave/i,[CalendarDays,'violet']],
 [/capacity|time|shift|attendance/i,[Clock3,'amber']],
 [/budget|cost|tax|price|payroll|payment|invoice|finance|account/i,[Calculator,'amber']],
 [/approval|quality|validat|certif|compliance/i,[BadgeCheck,'green']],
 [/risk|safety|security|permit|access/i,[ShieldCheck,'green']],
 [/loto|lockout|privacy/i,[LockKeyhole,'brand']],
 [/training|learning|education|skills/i,[GraduationCap,'violet']],
 [/employee|personnel|workforce|users|team|group|vendor|supplier/i,[Users,'blue']],
 [/organization|structure|routing|hierarchy|process|workflow|transaction/i,[Workflow,'violet']],
 [/stock|inventory|warehouse|material|catalog|product|bom/i,[Package,'teal']],
 [/delivery|transport|logistics|movement|transfer/i,[Truck,'teal']],
 [/production|manufactur|factory/i,[Factory,'teal']],
 [/maintenance|repair|equipment|engineering|asset/i,[Wrench,'brand']],
 [/document|record|journal|form|agreement|contract|signature/i,[FileText,'violet']],
 [/master|data|register/i,[Database,'teal']],
 [/guide|reference|help|knowledge/i,[BookOpen,'violet']],
];
const match=(label:string)=>semantics.find(([pattern])=>pattern.test(label))?.[1];
export function moduleVisual(code:string,label=''):Entry { return modules[code.toUpperCase()] ?? match(label) ?? [Briefcase,'brand']; }
export function submoduleVisual(path:string,label:string, fallback?:LucideIcon,code=''):Entry {
 const key=path.replace(/^organization_home\//,'');
 if(key.startsWith('module/') && !key.includes('/feature/')) return [FolderOpen,'violet'];
 return routes[key] ?? (key.startsWith('fin_transactions/')?routes.fin_transactions:undefined) ?? match(label) ?? (fallback?[fallback,moduleVisual(code)[1]]:[FolderOpen,moduleVisual(code)[1]]);
}
const colors:Record<Tone,string>={brand:'rgb(var(--c-brand))',blue:'#2875c1',violet:'#8555c5',green:'#14835f',amber:'#b9780b',teal:'#14878a'};
export function NavigationIcon({code,path,label='',fallback,compact=false}:{code?:string;path?:string;label?:string;fallback?:LucideIcon;compact?:boolean}){
 const [Icon,tone]=path!==undefined?submoduleVisual(path,label,fallback,code):moduleVisual(code??'',label);
 const hue=colors[tone];
 return <span aria-hidden='true' className={`inline-flex shrink-0 items-center justify-center rounded-xl ${compact?'h-8 w-8':'h-10 w-10'}`} style={{color:`color-mix(in srgb, ${hue} 66%, rgb(var(--c-ink)) 34%)`,backgroundColor:`color-mix(in srgb, ${hue} 13%, transparent)`}}>
  <Icon strokeWidth={1.9} className={compact?'h-[17px] w-[17px]':'h-5 w-5'}/>
 </span>;
}
