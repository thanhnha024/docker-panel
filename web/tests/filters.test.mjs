import test from 'node:test';
import assert from 'node:assert/strict';
import {
  containerCategory, filterAlerts, filterProjects, filterStats, normalizeStatus,
  readFilterParams, searchGroups, writeFilterParams,
} from '../js/filters.js';

// --- Fixtures ---

function container(name, overrides = {}) {
  return { name, image: 'img/' + name, state: 'running', status: 'Up 2 hours', health: '', exitCode: 0, ports: [], ...overrides };
}

function group(name, containers, dir = '') {
  return { name, dir, containers, running: containers.filter((c) => c.state === 'running').length };
}

const groups = () => [
  group('my-app', [
    container('my-app-web', { ports: [{ hostPort: 8080, containerPort: 80, proto: 'tcp' }] }),
    container('my-app-db', { image: 'postgres:15', health: 'unhealthy' }),
    container('my-app-job', { state: 'exited', status: 'Exited (1) 3 minutes ago', exitCode: 1 }),
  ], '/srv/apps/my-app'),
  group('blog', [
    container('blog-cache', { state: 'exited', status: 'Exited (0) 1 hour ago', exitCode: 0 }),
    container('blog-new', { state: 'created', status: 'Created' }),
  ], '/srv/sites/blog'),
  group('idle', [], '/srv/idle'),
  group('Standalone', [container('tool', { image: 'tools/redis:7', ports: [{ hostPort: 6380, containerPort: 6379, proto: 'tcp' }] })]),
];

// --- Search ---

test('search matches container name', () => {
  const result = searchGroups(groups(), 'cache');
  assert.deepEqual(result.map((g) => g.name), ['blog']);
  assert.deepEqual(result[0].containers.map((c) => c.name), ['blog-cache']);
});

test('search matches image', () => {
  const result = searchGroups(groups(), 'postgres');
  assert.deepEqual(result[0].containers.map((c) => c.name), ['my-app-db']);
});

test('search matches host and container port numbers', () => {
  assert.deepEqual(searchGroups(groups(), '8080')[0].containers.map((c) => c.name), ['my-app-web']);
  assert.deepEqual(searchGroups(groups(), '6379')[0].containers.map((c) => c.name), ['tool']);
  assert.deepEqual(searchGroups(groups(), ':6380')[0].containers.map((c) => c.name), ['tool']);
});

test('project name match keeps all containers', () => {
  const result = searchGroups(groups(), 'MY-APP');
  assert.equal(result.length, 1);
  assert.equal(result[0].containers.length, 3);
});

test('project dir match keeps all containers and matches empty groups', () => {
  assert.equal(searchGroups(groups(), 'sites/blog')[0].containers.length, 2);
  assert.deepEqual(searchGroups(groups(), 'srv/idle').map((g) => g.name), ['idle']);
});

test('search is trimmed and case-insensitive; empty returns everything', () => {
  assert.equal(searchGroups(groups(), '  POSTGRES ').length, 1);
  assert.equal(searchGroups(groups(), '').length, 4);
  assert.equal(searchGroups(groups(), 'nomatchxyz').length, 0);
});

// --- Status chips ---

test('container categories', () => {
  assert.equal(containerCategory(container('a')), 'running');
  assert.equal(containerCategory(container('a', { health: 'healthy' })), 'running');
  assert.equal(containerCategory(container('a', { health: 'unhealthy' })), 'unhealthy');
  assert.equal(containerCategory(container('a', { state: 'exited', exitCode: 137 })), 'errors');
  assert.equal(containerCategory(container('a', { state: 'exited', exitCode: -1, status: 'Exited (2) 1m ago' })), 'errors');
  assert.equal(containerCategory(container('a', { state: 'exited', exitCode: 0 })), 'stopped');
  assert.equal(containerCategory(container('a', { state: 'created' })), 'stopped');
  assert.equal(containerCategory(container('a', { state: 'paused' })), 'stopped');
});

test('status filter keeps only matching containers per group', () => {
  const errors = filterProjects(groups(), '', 'errors');
  assert.deepEqual(errors.groups.map((g) => g.name), ['my-app']);
  assert.deepEqual(errors.groups[0].containers.map((c) => c.name), ['my-app-job']);
  assert.equal(errors.containerCount, 1);

  const stopped = filterProjects(groups(), '', 'stopped');
  assert.deepEqual(stopped.groups.map((g) => g.name), ['blog']);
  assert.equal(stopped.containerCount, 2);

  const unhealthy = filterProjects(groups(), '', 'unhealthy');
  assert.deepEqual(unhealthy.groups[0].containers.map((c) => c.name), ['my-app-db']);

  const running = filterProjects(groups(), '', 'running');
  assert.deepEqual(running.groups.map((g) => g.name), ['my-app', 'Standalone']);
});

test('not created chip lists groups without containers', () => {
  const result = filterProjects(groups(), '', 'notcreated');
  assert.deepEqual(result.groups.map((g) => g.name), ['idle']);
  assert.equal(result.containerCount, 0);
});

test('counts are per group and reflect the search', () => {
  const all = filterProjects(groups(), '', 'all');
  assert.deepEqual(all.counts, { all: 4, running: 2, stopped: 1, unhealthy: 1, errors: 1, notcreated: 1 });
  assert.equal(all.containerCount, 6);

  const searched = filterProjects(groups(), 'my-app-', 'all');
  assert.deepEqual(searched.counts, { all: 1, running: 1, stopped: 0, unhealthy: 1, errors: 1, notcreated: 0 });
});

test('search and status combine', () => {
  const result = filterProjects(groups(), 'blog', 'running');
  assert.equal(result.groups.length, 0);
  assert.equal(result.counts.all, 1);
});

test('normalizeStatus rejects chips from another page', () => {
  assert.equal(normalizeStatus('projects', 'errors'), 'errors');
  assert.equal(normalizeStatus('alerts', 'errors'), 'all');
  assert.equal(normalizeStatus('alerts', 'died'), 'died');
  assert.equal(normalizeStatus('resources', 'died'), 'all');
});

// --- Resources and alerts ---

test('stats filter by container name', () => {
  const stats = [{ name: 'my-app-web' }, { name: 'tool' }];
  assert.deepEqual(filterStats(stats, 'APP').map((s) => s.name), ['my-app-web']);
  assert.equal(filterStats(stats, '').length, 2);
});

const alerts = [
  { container: 'my-app-web', reason: 'died', message: 'my-app-web died (exit code 1)' },
  { container: 'my-app-db', reason: 'unhealthy', message: 'my-app-db is unhealthy' },
  { container: 'tool', reason: 'died', message: 'tool died (exit code 137)' },
];

test('alert chips and counts', () => {
  const all = filterAlerts(alerts, '', 'all');
  assert.deepEqual(all.counts, { all: 3, died: 2, unhealthy: 1 });
  assert.equal(filterAlerts(alerts, '', 'died').alerts.length, 2);
  assert.equal(filterAlerts(alerts, '', 'unhealthy').alerts[0].container, 'my-app-db');
});

test('alert search matches container and reason and updates counts', () => {
  assert.equal(filterAlerts(alerts, 'tool', 'all').alerts.length, 1);
  assert.equal(filterAlerts(alerts, 'unhealthy', 'all').alerts.length, 1);
  const combined = filterAlerts(alerts, 'my-app', 'died');
  assert.deepEqual(combined.counts, { all: 2, died: 1, unhealthy: 1 });
  assert.equal(combined.alerts.length, 1);
});

// --- URL state ---

test('url params round trip', () => {
  assert.equal(writeFilterParams('my app', 'errors'), '?q=my+app&status=errors');
  assert.equal(writeFilterParams('', 'all'), '');
  assert.deepEqual(readFilterParams('?q=my+app&status=errors'), { q: 'my app', status: 'errors' });
  assert.deepEqual(readFilterParams(''), { q: '', status: 'all' });
});
