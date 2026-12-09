import {tryOmission} from '../evidence/contribution.js';
import {action, bytes, empty, grid, labelValue, node} from './dom.js';

const decisionNames = {
  required: '撤用后约定不成立',
  'layout-change': '约定仍符合，标记几何改变',
  'within-contract': '登记的观测维持一致',
  'invalid-control': '对照样本未通过'
};

export class OmissionPanel {
  constructor(controls, report, host) {
    this.controls = controls;
    this.report = report;
    this.host = host;
    this.controller = null;
    this.identity = '';
  }

  reset(session, phase) {
    const id = session?.serial + ':' + phase;
    if (id === this.identity) return;
    this.identity = id;
    this.controller?.abort();
    this.controller = new AbortController();
    this.host.replaceChildren();
    const plan = session?.plan;
    if (!plan || !session[phase]?.gate.pass) {
      this.controls.replaceChildren(empty('待本阶段通过后方可试撤'));
      this.report.replaceChildren();
      this.identity = '';
      return;
    }
    const select = node('select', {attrs: {'aria-label': '试撤用单元'}});
    for (const packet of plan.packets) {
      if (phase === 'first' && packet.phase !== 'first') continue;
      for (const member of packet.members) {
        select.append(node('option', {text: member.label + ' · ' + bytes(member.bytes), attrs: {
          value: member.unit
        }}));
      }
    }
    const button = action('生成对照', () =>
      this.analyze(session, phase, select.value, button));
    this.controls.replaceChildren(select, button);
    this.report.replaceChildren(empty('选择一单元查看撤用对已登记标记的影响'));
  }

  async analyze(session, phase, unit, button) {
    const signal = this.controller.signal;
    button.disabled = true;
    this.report.replaceChildren(empty('在独立画框内读取对照…'));
    try {
      const report = await tryOmission(this.host, session.plan, phase, unit, signal);
      if (signal.aborted) return;
      this.report.replaceChildren(
        node('strong', {text: decisionNames[report.decision]}),
        labelValue('制版组', report.owner),
        labelValue('单元体积', bytes(report.bytes)),
        labelValue('几何变化', report.layout.join('、') || '无'),
        grid(['标记属性', '原版', '撤用'], report.changes, row => [
          row.key, row.from, row.to
        ], {emptyText: '登记属性没有变化'})
      );
    } catch (error) {
      if (!signal.aborted) this.report.replaceChildren(empty(error.message));
    } finally {
      if (!signal.aborted) button.disabled = false;
    }
  }
}
