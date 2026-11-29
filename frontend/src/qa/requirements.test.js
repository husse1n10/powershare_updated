import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { LangProvider } from '../contexts/LangContext';
import { useAuth } from '../contexts/AuthContext';
import api from '../services/api';
import Register from '../components/Auth/Register';
import Login from '../components/Auth/Login';
import PendingApplication from '../components/Subscriber/PendingApplication';
import OwnerGenerators from '../components/Owner/OwnerGenerators';
import OwnerSubscribers from '../components/Owner/OwnerSubscribers';
import SupportPage from '../components/Shared/SupportPage';
import AdminAudit from '../components/Admin/AdminAudit';
import { AdminUsers } from '../components/Admin/AdminPages';
import { auditActorLabel } from '../utils/auditActor';

jest.mock('../services/api', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() }));
jest.mock('../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../contexts/ConfirmDialogContext', () => ({ useConfirmDialog: () => jest.fn().mockResolvedValue(false) }));

let root, container, login;
function LocationProbe() { return <output id="test-location">{useLocation().pathname}</output>; }
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers(); jest.clearAllMocks(); localStorage.clear();
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  login = jest.fn(); useAuth.mockReturnValue({ user: { id: 1, role: 'admin' }, login, refreshUser: jest.fn() });
  api.get.mockResolvedValue({ data: [] }); api.post.mockResolvedValue({ data: {} });
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  jest.clearAllTimers(); jest.useRealTimers();
});
async function render(element, language = 'en') {
  localStorage.setItem('lang', language);
  await act(async () => root.render(<LangProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{element}<LocationProbe /></MemoryRouter></LangProvider>));
}
async function change(element, value) {
  await act(async () => Simulate.change(element, { target: { name: element.name, value } }));
}
async function click(element) { await act(async () => Simulate.click(element)); }
async function submit(element) { await act(async () => Simulate.submit(element)); }

test('FR-002 registration is available without loading or choosing a provider', async () => {
  await render(<Register />);
  expect(api.get).not.toHaveBeenCalled();
  expect(document.querySelector('[name="generator_id"]')).toBeNull();
  expect(document.querySelector('[name="location_address"]')).toBeNull();
  expect(document.querySelector('#register-name')).not.toBeNull();
  await act(async () => {
    expect(document.querySelector('form').checkValidity()).toBe(false);
  });
});

test('FR-002 signup sends account details only, then offers sign-in', async () => {
  await render(<Register />);
  const phone = document.querySelector('#register-phone');
  expect(document.querySelector('#register-phone-prefix').textContent).toBe('+961');
  expect(phone.value).toBe('');
  for (const [id, value] of [['name', 'QA New User'], ['username', 'qanewuser'], ['password', 'Abc123!x']]) await change(document.querySelector('#register-' + id), value);
  for (const value of ['312345', '711234567', '7112345678', '7112345a']) {
    await change(phone, value);
    await act(async () => {
      expect(phone.checkValidity()).toBe(false);
    });
  }
  expect(document.querySelector('#register-phone-error').textContent).toBe('Enter seven or eight digits after +961.');
  await change(phone, '3123456');
  expect(phone.checkValidity()).toBe(true);
  await change(phone, '71123456');
  expect(phone.value).toBe('71123456');
  const form = document.querySelector('form');
  const confirmation = document.querySelector('#register-confirm-password');
  expect(confirmation.type).toBe('password');
  expect(form.checkValidity()).toBe(false);
  await change(confirmation, 'Different123!');
  await submit(form);
  expect(api.post).not.toHaveBeenCalled();
  expect(document.querySelector('#register-password-mismatch').textContent).toBe('Passwords do not match.');
  expect(document.activeElement).toBe(confirmation);
  await change(confirmation, 'Abc123!x');
  expect(document.querySelector('#register-password-mismatch')).toBeNull();
  expect(form.checkValidity()).toBe(true);
  await submit(form);
  expect(api.post).toHaveBeenCalledWith('/auth/register', expect.objectContaining({ username: 'qanewuser', password: 'Abc123!x', phone: '+96171123456' }));
  expect(api.post.mock.calls[0][1]).not.toHaveProperty('generator_id');
  expect(api.post.mock.calls[0][1]).not.toHaveProperty('confirm_password');
  expect(document.body.textContent).toContain('Account created. Sign in');
});

test('FR-043 the signup form accepts a strong eight-character password and rejects weak forms', async () => {
  await render(<Register />); const field = document.querySelector('#register-password');
  expect(field.minLength).toBe(8); const rule = new RegExp('^(?:' + field.pattern + ')$', 'v');
  expect(rule.test('Abc123!x')).toBe(true);
  for (const weak of ['Ab1!xyz', '12345678', 'abcdefgh', 'ABCDEFGH', 'Pass1234', 'Abc123! ']) expect(rule.test(weak)).toBe(false);
});

test.each(['admin', 'owner', 'collector', 'subscriber'])('FR-001 login routes the %s role correctly', async role => {
  login.mockResolvedValue({ role }); await render(<Login />);
  await change(document.querySelector('#login-username'), ' qauser '); await change(document.querySelector('#login-password'), 'Abc123!x');
  await submit(document.querySelector('form'));
  expect(login).toHaveBeenCalledWith('qauser', 'Abc123!x'); expect(document.querySelector('#test-location').textContent).toBe('/' + role);
});

test('FR-001 failed login displays a generic error and keeps the sign-in page', async () => {
  login.mockRejectedValue({ response: { data: { error: 'Invalid credentials' } } }); await render(<Login />);
  await change(document.querySelector('#login-username'), 'qauser'); await change(document.querySelector('#login-password'), 'Wrong123!');
  await submit(document.querySelector('form'));
  expect(document.querySelector('.alert-danger').textContent).toContain('Invalid credentials'); expect(document.body.textContent).not.toContain('Wrong123!');
});

test('FR-002 no available plans is an onboarding state after account creation', async () => {
  await render(<PendingApplication application={{ status: 'unselected' }} onRefresh={jest.fn()} />);
  expect(api.get).toHaveBeenCalledWith('/subscriber/registration-destinations');
  expect(document.body.textContent).toContain('Your account is ready');
  expect(document.body.textContent).toContain('No subscription plans are available');
});

test('FR-002 a subscriber can tap a plan box and request the selected plan', async () => {
  api.get.mockResolvedValue({ data: [
    { id: 7, name: 'QA Generator', location_name: 'QA area', provider_name: 'QA Provider', plans: [{ id: 19, name: 'Family', ampere: '10.00' }, { id: 20, name: 'Basic', ampere: '5.00' }] },
    { id: 8, name: 'Other Generator', location_name: 'Other area', plans: [{ id: 21, name: 'Basic', ampere: '5.00' }] },
  ] });
  const refreshed = jest.fn(); await render(<PendingApplication application={{ status: 'unselected' }} onRefresh={refreshed} />);
  const form = document.querySelector('form');
  const radios = [...form.querySelectorAll('input[type="radio"][name="plan_id"]')];
  expect(form.querySelector('select')).toBeNull();
  expect([...form.querySelectorAll('.application-plan-heading')].map(heading => heading.textContent)).toEqual(['QA area — QA Generator — QA Provider', 'Other area — Other Generator']);
  expect(radios.map(radio => radio.value)).toEqual(['19', '20', '21']);
  expect(radios[2].getAttribute('aria-describedby')).toBe('application-generator-8');
  expect(form.querySelector('button').disabled).toBe(true);
  await act(async () => radios[1].closest('label').click());
  expect(radios[1].checked).toBe(true);
  await act(async () => radios[2].closest('label').click());
  expect(radios.filter(radio => radio.checked)).toEqual([radios[2]]);
  expect(radios[2].closest('label').classList.contains('selected')).toBe(true);
  await change(document.querySelector('#application-address'), 'QA installation address');
  await submit(form);
  expect(api.post).toHaveBeenCalledWith('/subscriber/registration-application', { generator_id: 8, plan_id: 21, location_address: 'QA installation address' });
  expect(refreshed).toHaveBeenCalledTimes(1);
});

test('FR-007 generator creation does not request a meter number', async () => {
  await render(<OwnerGenerators />);
  await click([...document.querySelectorAll('button')].find(b => /Add Generator/.test(b.textContent)));
  const form = document.querySelector('#genForm'); expect(form).not.toBeNull();
  expect(form.textContent).not.toMatch(/meter|عداد/i);
});

test('an owner can manually add a subscriber using a plan from their dropdown', async () => {
  api.get.mockImplementation(async url => ({ data: url === '/owner/plans' ? [
    { id: 21, generator_name: 'North Generator', name: 'Basic', ampere: 5, monthly_cost_lbp: 250000 },
    { id: 33, generator_name: 'South Generator', name: 'Basic', ampere: 5, monthly_cost_lbp: 250000 },
  ] : [] }));
  await render(<OwnerSubscribers />);
  await click([...document.querySelectorAll('button')].find(button => button.textContent.includes('Create Subscriber')));
  const form = document.querySelector('#subForm');
  const plans = form.querySelector('select[name="plan_id"]');
  const save = document.querySelector('button[form="subForm"]');
  expect(api.get).toHaveBeenCalledWith('/owner/plans');
  expect([...plans.options].map(option => option.value)).toEqual(['', '21', '33']);
  expect(plans.options[2].textContent).toContain('South Generator - Basic');
  expect(save.disabled).toBe(true);
  await submit(form);
  expect(api.post).not.toHaveBeenCalled();

  const [name, address] = form.querySelectorAll('input[required]');
  await change(name, 'QA Manual Subscriber');
  await change(address, 'QA installation address');
  await change(plans, '33');
  expect(save.disabled).toBe(false);
  await submit(form);
  expect(api.post).toHaveBeenCalledWith('/owner/subscribers/create', expect.objectContaining({
    full_name: 'QA Manual Subscriber', location_address: 'QA installation address', plan_id: '33', initial_kwh_consumed: 0,
  }));
});

test('manual subscriber creation is unavailable when the owner has no plans', async () => {
  await render(<OwnerSubscribers />);
  await click([...document.querySelectorAll('button')].find(button => button.textContent.includes('Create Subscriber')));
  const plans = document.querySelector('#subscriber-plan');
  expect(plans.disabled).toBe(true);
  expect(plans.options[0].textContent).toBe('No plans found');
  expect(document.querySelector('button[form="subForm"]').disabled).toBe(true);
});

test('FR-040 support tickets expose a focusable control and a named reply button', async () => {
  const ticket = { id: 1, subject: 'QA access', status: 'open', category: 'technical', priority: 'low', description: 'QA record', created_at: '2026-11-14T00:00:00Z', updated_at: '2026-11-14T00:00:00Z', replies: [] };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/support/tickets' ? [ticket] : ticket }));
  await render(<SupportPage />); const opener = document.querySelector('button[aria-label="Open ticket: QA access"]');
  expect(opener).not.toBeNull(); opener.focus(); expect(document.activeElement).toBe(opener);
  await click(opener); expect(document.querySelector('button[aria-label="Send reply"]')).not.toBeNull();
});

test('FR-045 audit rows display an available actor name instead of only the numeric ID', async () => {
  api.get.mockResolvedValue({ data: [{ id: 1, user_id: 8, full_name: 'QA Administrator', action: 'LOGIN_SUCCESS', created_at: '2026-11-14T00:00:00Z' }] });
  await render(<AdminAudit />); expect(document.body.textContent).toContain('QA Administrator');
  expect(auditActorLabel({ username: 'qauser', user_id: 8 })).toBe('qauser'); expect(auditActorLabel({ user_id: 8 })).toBe('8'); expect(auditActorLabel({})).toBe('System');
  api.get.mockResolvedValueOnce({ data: [] });
  await change(document.querySelector('[aria-label="Search audit log"]'), '  subscription  ');
  await act(async () => jest.advanceTimersByTime(250));
  expect(api.get).toHaveBeenLastCalledWith('/admin/audit-logs', expect.objectContaining({
    params: { limit: 300, search: 'subscription' }
  }));
  expect(document.body.textContent).toContain('No matching audit records.');
});

test('FR-046 Arabic user management translates the observed English controls', async () => {
  api.get.mockResolvedValue({ data: { users: [{ id: 1, full_name: 'QA Admin', username: 'qaadmin', role: 'admin', is_active: 1 }], total: 1 } });
  await render(<AdminUsers />, 'ar'); await act(async () => jest.advanceTimersByTime(400));
  const text = document.body.textContent;
  expect(text).toContain('إنشاء مستخدم'); expect(text).toContain('جميع الأدوار'); expect(text).toContain('حساب مدير محمي');
  expect(text).not.toContain('Create User'); expect(text).not.toContain('Protected admin'); expect(document.documentElement.dir).toBe('rtl');
});
