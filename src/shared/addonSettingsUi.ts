/** #799 自绘设置页可选控件。文字为纯文本或组件多语言映射，不开放内部 DOM 结构。 */
import type { AddonLocalizedText } from './addonSettings'
import type { AddonResourceState } from './addonRuntimeResources'
import type { AddonToolState } from './addonTools'

export interface AddonSettingsControl<T> {
  readonly element: HTMLElement
  /** 替换显示参数和回调，不替换根节点。 */
  update(options: T): void
  /** 撤下控件并解除订阅；页面卸载时统一回收。 */
  dispose(): void
}

export interface AddonSettingStatus {
  readonly tone: 'neutral' | 'ready' | 'busy' | 'warning' | 'error'
  readonly text: AddonLocalizedText
}

export interface AddonExpandableSetting {
  readonly label: AddonLocalizedText
  readonly status?: AddonSettingStatus
  readonly toggle?: {
    readonly checked: boolean
    readonly label?: AddonLocalizedText
    onChange(checked: boolean): void
  }
}

export interface AddonExpandableControl extends AddonSettingsControl<AddonExpandableSetting> {
  /** 默认收起。直接读写 open 或向设置定位面传入内容区内的落点。 */
  readonly element: HTMLDetailsElement
  readonly content: HTMLElement
}

export type AddonResourceItem = {
  readonly label: AddonLocalizedText
  readonly description?: AddonLocalizedText
} & (
  | { readonly kind: 'bundled'; openDirectory?(): void }
  | { readonly kind: 'tool'; readonly status: AddonSettingStatus; configure(): void; openDirectory?(): void }
  | {
    readonly kind: 'package'
    /** 本组件在 setup.runtimeResources 登记的资源名与可选来源 ID。 */
    readonly resource: string
    readonly source?: string
    /** 未选路径传 false：缺失为中性提示，仍可预下载。 */
    readonly required?: boolean
    /** 已核实状态供组件汇总当前所选方案；不含文件内容或下载地址。 */
    onState?(state: AddonResourceState): void
  }
)

/** 申请、撤销只通知组件。实际授权必须走宿主受控操作，再将权威状态传回 update。 */
export type AddonPermissionItem = {
  readonly operation: 'read' | 'execute'
  readonly source: AddonLocalizedText
  readonly target: AddonLocalizedText
} & (
  | { readonly granted: false; request?(): void }
  | { readonly granted: true; revoke?(): void }
)

/** 配置由平台维护；旧的 status + configure 形式仍可直接使用。 */
export interface AddonToolResourceItem {
  readonly kind: 'tool'
  /** 本组件 setup.tools.register 登记的程序名。 */
  readonly tool: string
  readonly label: AddonLocalizedText
  readonly description?: AddonLocalizedText
  readonly required?: boolean
  onState?(state: AddonToolState): void
}

export interface AddonSettingsControlsFacet {
  /** 旧宿主只有组件自备 configure 的资源行。 */
  readonly toolPicker?: true
  /** 打开权限管理并定位到本组件，无需持有单条权限记录。旧代次调用无效。 */
  managePermissions?(): void
  expandable(options: AddonExpandableSetting): AddonExpandableControl
  status(options: AddonSettingStatus): AddonSettingsControl<AddonSettingStatus>
  resource(options: AddonToolResourceItem): AddonSettingsControl<AddonToolResourceItem>
  resource(options: AddonResourceItem): AddonSettingsControl<AddonResourceItem>
  permission(options: AddonPermissionItem): AddonSettingsControl<AddonPermissionItem>
}
