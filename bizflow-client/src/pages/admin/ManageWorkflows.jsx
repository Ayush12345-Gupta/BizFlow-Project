import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Edit3, GitBranch, Plus, Search, Trash2 } from 'lucide-react';
import AdminModal from '../../components/admin/AdminModal.jsx';
import {
  createWorkflow,
  deleteWorkflow as deleteWorkflowRequest,
  updateWorkflow,
} from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { matchesSearchTerms } from '../../utils/helpers.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, FormActions, useAdminWorkspace } from './adminShared.jsx';

const emptyWorkflow = { name: '', category: 'All categories', active: true, stages: [{ id: `stage-${Date.now()}`, name: '', department: '', officerId: '' }] };

function ManageWorkflows() {
  const { adminData, searchTerm, refreshData } = useAdminWorkspace();
  const [query, setQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyWorkflow);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const departments = adminData.departments.map((department) => department.name);
  const categories = adminData.categories || [];
  const officers = adminData.users.filter((person) => person.role === 'officer' && person.status === 'active');
  const workflows = useMemo(() => adminData.workflows.filter((workflow) => (
    matchesSearchTerms([workflow.name, workflow.category], query, searchTerm)
  )), [adminData.workflows, query, searchTerm]);

  function officersForDepartment(departmentName) {
    if (!departmentName) return [];
    return officers.filter((officer) => officer.department === departmentName);
  }

  function openEditor(workflow = null) {
    setEditing(workflow);
    const defaultDepartment = departments[0] || '';
    const defaultOfficer = officersForDepartment(defaultDepartment)[0]?.id || '';
    setForm(workflow ? { ...workflow, stages: workflow.stages.map((stage) => ({ ...stage })) } : { ...emptyWorkflow, stages: [{ id: `stage-${Date.now()}`, name: '', department: defaultDepartment, officerId: defaultOfficer }] });
    setError('');
    setEditorOpen(true);
  }

  function updateStage(index, key, value) {
    setForm((current) => ({
      ...current,
      stages: current.stages.map((stage, stageIndex) => {
        if (stageIndex !== index) return stage;
        if (key === 'department') {
          const compatible = officersForDepartment(value);
          const nextOfficerId = compatible.some((officer) => officer.id === stage.officerId) ? stage.officerId : '';
          return { ...stage, department: value, officerId: nextOfficerId };
        }
        return { ...stage, [key]: value };
      }),
    }));
  }

  function moveStage(index, direction) {
    setForm((current) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= current.stages.length) return current;
      const stages = [...current.stages];
      [stages[index], stages[targetIndex]] = [stages[targetIndex], stages[index]];
      return { ...current, stages };
    });
  }

  async function saveWorkflow(event) {
    event.preventDefault();
    const name = form.name.trim();
    const stages = form.stages.map((stage) => ({ ...stage, name: stage.name.trim() }));
    if (!name || !stages.length || stages.some((stage) => !stage.name || !stage.department)) {
      setError('Enter a workflow name and give every stage a name and department.');
      return;
    }
    if (adminData.workflows.some((workflow) => workflow.name.toLowerCase() === name.toLowerCase() && workflow.id !== editing?.id)) {
      setError('A workflow with this name already exists.');
      return;
    }
    setSaving(true);
    try {
      const payload = { name, category: form.category, active: form.active, stages };
      if (editing) {
        await updateWorkflow(editing.id, payload);
      } else {
        await createWorkflow(payload);
      }
      await refreshData();
      setEditorOpen(false);
      setError('');
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, 'Unable to save the workflow.'));
    } finally {
      setSaving(false);
    }
  }

  async function removeWorkflow(workflow) {
    if (!window.confirm(`Delete the workflow “${workflow.name}”?`)) return;
    try {
      await deleteWorkflowRequest(workflow.id);
      await refreshData();
    } catch (deleteError) {
      setError(getApiErrorMessage(deleteError, 'Unable to delete the workflow.'));
    }
  }

  return (
    <section className="admin-page">
      <AdminPageHeading title="Workflow management" description="Define review stages, departmental ownership, and officer responsibilities." action={<button className="admin-button admin-button--primary" onClick={() => openEditor()} type="button"><Plus size={16} /> Create workflow</button>} />
      <DemoNotice>Workflow stages and officer assignments are stored in MongoDB as configuration templates. Applications are currently assigned to officers manually; automatic workflow routing is not enabled.</DemoNotice>
      {error && !editorOpen && <ErrorNotice>{error}</ErrorNotice>}
      <section className="admin-panel">
        <div className="admin-toolbar"><label className="admin-filter-search"><Search size={16} /><input aria-label="Search workflows" onChange={(event) => setQuery(event.target.value)} placeholder="Search workflows" value={query} /></label><span className="admin-result-count">{workflows.length} workflows</span></div>
        {workflows.length ? <div className="admin-workflow-list">{workflows.map((workflow) => <article className="admin-workflow-card" key={workflow.id}>
          <div className="admin-workflow-card-head"><span className="admin-square-icon"><GitBranch size={18} /></span><div><h3>{workflow.name}</h3><p>{workflow.category} · {workflow.stages.length} stages</p></div><span className={`admin-status admin-status--${workflow.active ? 'active' : 'inactive'}`}>{workflow.active ? 'Active' : 'Inactive'}</span><div className="admin-row-actions"><button aria-label={`Edit ${workflow.name}`} className="admin-icon-button" onClick={() => openEditor(workflow)} title="Edit workflow" type="button"><Edit3 size={16} /></button><button aria-label={`Delete ${workflow.name}`} className="admin-icon-button admin-icon-button--danger" onClick={() => removeWorkflow(workflow)} title="Delete workflow" type="button"><Trash2 size={16} /></button></div></div>
          <ol className="admin-stage-list">{workflow.stages.map((stage, index) => {
            const officer = adminData.users.find((person) => person.id === stage.officerId);
            return <li key={stage.id || `${workflow.id}-${index}`}><span className="admin-stage-number">{index + 1}</span><div><strong>{stage.name}</strong><small>{stage.department} · {officer?.name || 'Officer unassigned'}</small></div></li>;
          })}</ol>
        </article>)}</div> : <EmptyState title="No workflows found" description="Create a workflow to define its first review stage." />}
      </section>
      {editorOpen && <AdminModal onClose={() => setEditorOpen(false)} title={editing ? 'Edit workflow' : 'Create workflow'} wide>
        <form className="admin-form" onSubmit={saveWorkflow}>
          <label>Workflow name<input maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} required value={form.name} /></label>
          <label>Business category<select onChange={(event) => setForm({ ...form, category: event.target.value })} value={form.category}><option>All categories</option>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
          <label className="admin-inline-checkbox"><input checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} type="checkbox" /> Workflow active</label>
          <div className="admin-stage-editor-heading"><div><strong>Review stages</strong><small>Assign each stage to a department and officer.</small></div><button className="admin-button admin-button--secondary admin-button--small" onClick={() => setForm((current) => ({ ...current, stages: [...current.stages, { id: `stage-${Date.now()}`, name: '', department: departments[0] || '', officerId: '' }] }))} type="button"><Plus size={14} /> Add stage</button></div>
          {form.stages.map((stage, index) => <fieldset className="admin-stage-editor" key={stage.id}>
            <legend>Stage {index + 1}</legend>
            <label>Stage name<input maxLength={100} onChange={(event) => updateStage(index, 'name', event.target.value)} required value={stage.name} /></label>
            <label>Department<select onChange={(event) => updateStage(index, 'department', event.target.value)} required value={stage.department}><option value="">Select department</option>{departments.map((department) => <option key={department}>{department}</option>)}</select></label>
            <label>Responsible officer<select onChange={(event) => updateStage(index, 'officerId', event.target.value)} value={stage.officerId || ''}><option value="">Unassigned</option>{officersForDepartment(stage.department).map((officer) => <option key={officer.id} value={officer.id}>{officer.name}</option>)}</select>{stage.department && !officersForDepartment(stage.department).length && <small>No active officer is assigned to this department.</small>}</label>
            <div className="admin-stage-editor-actions">
              {form.stages.length > 1 && <button aria-label={`Move stage ${index + 1} up`} className="admin-icon-button" disabled={index === 0} onClick={() => moveStage(index, -1)} title="Move stage up" type="button"><ArrowUp size={15} /></button>}
              {form.stages.length > 1 && <button aria-label={`Move stage ${index + 1} down`} className="admin-icon-button" disabled={index === form.stages.length - 1} onClick={() => moveStage(index, 1)} title="Move stage down" type="button"><ArrowDown size={15} /></button>}
              {form.stages.length > 1 && <button aria-label={`Remove stage ${index + 1}`} className="admin-link-danger" onClick={() => setForm((current) => ({ ...current, stages: current.stages.filter((_, stageIndex) => stageIndex !== index) }))} type="button"><Trash2 size={14} /> Remove stage</button>}
            </div>
          </fieldset>)}
          {!departments.length && <p className="admin-form-hint">Create a department before assigning workflow stages.</p>}
          <ErrorNotice>{error}</ErrorNotice>
          <FormActions onCancel={() => setEditorOpen(false)} submitLabel={saving ? 'Saving…' : editing ? 'Save workflow' : 'Create workflow'} />
        </form>
      </AdminModal>}
    </section>
  );
}

export default ManageWorkflows;
