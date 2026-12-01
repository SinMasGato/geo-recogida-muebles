import fs from 'fs/promises';
import path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, closeTestPool, resetTestData } from './helpers';

const PREFIX = 'vitest-bcn-';
const PASS = 'TestPass123!';
// UUIDs de usuarios de test que subieron archivos, para limpiarlos al final.
const uploadedByTestUserIds: string[] = [];

async function registerAndLogin(suffix: string) {
  const email = `${PREFIX}${suffix}@ejemplo.com`;
  const res = await api()
    .post('/api/auth/register')
    .send({
      email,
      password: PASS,
      displayName: `Test ${suffix}`,
    });

  expect([200, 201]).toContain(res.status);
  const cookies = res.headers['set-cookie'];
  const cookieHeader = Array.isArray(cookies) ? cookies.join('; ') : (cookies ?? '');
  const accessToken = res.body?.data?.accessToken ?? res.body?.accessToken;
  expect(accessToken).toBeTruthy();

  return {
    email,
    accessToken: accessToken as string,
    cookieHeader,
  };
}

function extractPinId(body: any): string | undefined {
  return body?.data?.pin?.id ?? body?.data?.id ?? body?.pin?.id ?? body?.id;
}

function extractPinsList(body: any): Array<{ id: string }> {
  const list = body?.data?.pins ?? body?.data ?? body?.pins ?? body;
  return Array.isArray(list) ? list : [];
}

describe('IntegraciÃ³n Backend: Auth, PostGIS y Reserva AtÃ³mica', () => {
  beforeAll(async () => {
    await resetTestData(PREFIX);
  });

  beforeEach(async () => {
    await resetTestData(PREFIX);
  });

  afterAll(async () => {
    await resetTestData(PREFIX);
    // Los tests de media suben binarios de prueba: limpiamos solo los
    // directorios de los usuarios que creÃ³ esta suite.
    const uploadsRoot = path.resolve(process.cwd(), 'uploads', 'pins');
    for (const userId of uploadedByTestUserIds) {
      await fs.rm(path.join(uploadsRoot, userId), { recursive: true, force: true });
    }
    await closeTestPool();
  });

  it('responde OK en /api/health', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
  });

  it('rota el refresh token y detecta reutilizaciÃ³n de token revocado', async () => {
    const user = await registerAndLogin('auth');

    const firstRefresh = await api()
      .post('/api/auth/refresh')
      .set('Cookie', user.cookieHeader);

    expect(firstRefresh.status).toBe(200);
    const refreshedToken = firstRefresh.body?.data?.accessToken ?? firstRefresh.body?.accessToken;
    expect(refreshedToken).toBeTruthy();

    const rotatedCookies = firstRefresh.headers['set-cookie'];
    const rotatedCookieHeader = Array.isArray(rotatedCookies)
      ? rotatedCookies.join('; ')
      : (rotatedCookies ?? '');

    // Reutilizar el refresh token anterior debe ser rechazado por la rotaciÃ³n/detecciÃ³n
    const reuseAttempt = await api()
      .post('/api/auth/refresh')
      .set('Cookie', user.cookieHeader);

    expect([401, 403]).toContain(reuseAttempt.status);
    expect(rotatedCookieHeader).toBeTruthy();
  });

  it('crea un pin en Barcelona y lo encuentra en bÃºsqueda por radio y bbox PostGIS', async () => {
    const user = await registerAndLogin('geo');

    // Coordenadas cerca de PlaÃ§a Catalunya / Eixample, Barcelona
    const createRes = await api()
      .post('/api/pins')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        category: 'silla',
        title: 'Silla de madera junto a contenedor',
        description: 'Buen estado general',
        lat: 41.3879,
        lng: 2.1699,
      });

    expect([200, 201], `Crear pin fallÃ³: ${JSON.stringify(createRes.body)}`).toContain(createRes.status);
    const createdId = extractPinId(createRes.body);
    expect(createdId).toBeTruthy();

    // BÃºsqueda por radio de 500 m
    const radiusRes = await api()
      .get('/api/pins')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .query({ lat: 41.388, lng: 2.17, radius: 500 });

    expect(radiusRes.status).toBe(200);
    const itemsRadius = extractPinsList(radiusRes.body);
    expect(itemsRadius.some((p) => p.id === createdId)).toBe(true);

    // BÃºsqueda por bbox que incluye el punto
    const bboxRes = await api()
      .get('/api/pins')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .query({ minLat: 41.380, minLng: 2.160, maxLat: 41.395, maxLng: 2.180 });

    expect(bboxRes.status).toBe(200);
    const itemsBbox = extractPinsList(bboxRes.body);
    expect(itemsBbox.some((p) => p.id === createdId)).toBe(true);
  });

  it('evita doble reserva concurrente (FOR UPDATE): solo 1 usuario gana', async () => {
    const author = await registerAndLogin('author');
    const collectorA = await registerAndLogin('collector-a');
    const collectorB = await registerAndLogin('collector-b');

    const createRes = await api()
      .post('/api/pins')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        category: 'sofa',
        title: 'SofÃ¡ de dos plazas',
        lat: 41.3917,
        lng: 2.1649,
      });

    expect([200, 201], `Crear pin autor fallÃ³: ${JSON.stringify(createRes.body)}`).toContain(createRes.status);
    const pinId = extractPinId(createRes.body);
    expect(pinId).toBeTruthy();

    const [resA, resB] = await Promise.all([
      api()
        .post(`/api/pins/${pinId}/reserve`)
        .set('Authorization', `Bearer ${collectorA.accessToken}`),
      api()
        .post(`/api/pins/${pinId}/reserve`)
        .set('Authorization', `Bearer ${collectorB.accessToken}`),
    ]);
    const statuses = [resA.status, resB.status].sort();
    expect(statuses[0]).toBe(200);
    expect(statuses[1]).toBe(409);

  });
  it('sube una imagen PNG vÃ¡lida mediante storageProvider y rechaza archivos falsos (Magic Bytes)', async () => {
    const user = await registerAndLogin('media');

    // Cabecera binaria real de un PNG (16 bytes: firma PNG + inicio de chunk IHDR)
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);

    // 1. Solicitar URL prefirmada para imagen vÃ¡lida
    const presignRes = await api()
      .post('/api/media/presign')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        contentType: 'image/png',
        sizeBytes: validPng.length,
      });

    expect([200, 201]).toContain(presignRes.status);
    const uploadUrl: string = presignRes.body?.data?.uploadUrl ?? presignRes.body?.uploadUrl;
    const photoUrl: string = presignRes.body?.data?.photoUrl ?? presignRes.body?.photoUrl;
    expect(uploadUrl).toBeTruthy();
    expect(photoUrl).toContain('/pins/');
    uploadedByTestUserIds.push(new URL(photoUrl).pathname.split('/')[3]);

    // Extraemos solo la ruta (/api/media/upload/:token) para enviarla con Supertest
    const uploadPath = new URL(uploadUrl).pathname;

    // 2. Subir el binario vÃ¡lido
    const uploadRes = await api()
      .put(uploadPath)
      .set('Content-Type', 'image/png')
      .send(validPng);

    expect([200, 201]).toContain(uploadRes.status);

    // 3. Seguridad: intentar subir texto plano disfrazado de PNG
    const fakeBuffer = Buffer.from('esto no es un archivo png real');
    const fakePresignRes = await api()
      .post('/api/media/presign')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        contentType: 'image/png',
        sizeBytes: fakeBuffer.length,
      });

    expect([200, 201]).toContain(fakePresignRes.status);
    const fakeUploadUrl: string =
      fakePresignRes.body?.data?.uploadUrl ?? fakePresignRes.body?.uploadUrl;
    const fakeUploadPath = new URL(fakeUploadUrl).pathname;

    const fakeUploadRes = await api()
      .put(fakeUploadPath)
      .set('Content-Type', 'image/png')
      .send(fakeBuffer);

    expect(fakeUploadRes.status).toBe(400);
  });

  it('borra la imagen del storage al eliminar el pin que la referenciaba', async () => {
    const user = await registerAndLogin('delete-photo');
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);

    const presignRes = await api()
      .post('/api/media/presign')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ contentType: 'image/png', sizeBytes: validPng.length });
    expect(presignRes.status).toBe(200);

    const uploadUrl: string = presignRes.body.data.uploadUrl;
    const photoUrl: string = presignRes.body.data.photoUrl;
    uploadedByTestUserIds.push(new URL(photoUrl).pathname.split('/')[3]);
    await api()
      .put(new URL(uploadUrl).pathname)
      .set('Content-Type', 'image/png')
      .send(validPng)
      .expect(201);

    const relativePath = photoUrl.replace('http://localhost:4000/uploads/', '');
    const absolutePath = path.resolve(process.cwd(), 'uploads', relativePath);
    await expect(fs.access(absolutePath)).resolves.toBeUndefined();

    const createRes = await api()
      .post('/api/pins')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ category: 'silla', lat: 41.39, lng: 2.17, photoUrl });
    expect([200, 201], `Crear pin con foto fallÃ³: ${JSON.stringify(createRes.body)}`).toContain(createRes.status);
    const pinId = extractPinId(createRes.body)!;

    await api()
      .delete(`/api/pins/${pinId}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    await expect(fs.access(absolutePath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('permite publicar en modo domicilio con logÃ­stica fÃ­sica y ofusca coordenadas para terceros', async () => {
    const homeowner = await registerAndLogin('homeowner');
    const neighbor = await registerAndLogin('neighbor');

    const exactLat = 41.3855;
    const exactLng = 2.1622;

    const createRes = await api()
      .post('/api/pins')
      .set('Authorization', `Bearer ${homeowner.accessToken}`)
      .send({
        category: 'mesa',
        title: 'Mesa de comedor de roble',
        description: 'Impecable, se retira por mudanza',
        lat: exactLat,
        lng: exactLng,
        pickupMode: 'domicilio',
        homeLogistics: {
          floorNumber: 3,
          hasElevator: true,
          isDisassembled: false,
          needsHelpCarrying: true,
          transportSize: 'dos_personas',
          widthCm: 160,
          heightCm: 75,
          depthCm: 90,
          dimensionsApprox: '160x75x90 cm',
          weightApproxKg: 45,
          timeSlots: 'Tardes de 18:00 a 20:30',
        },
      });

    expect([200, 201], `Crear pin domicilio fallÃ³: ${JSON.stringify(createRes.body)}`).toContain(createRes.status);
    const pinId = extractPinId(createRes.body);
    expect(pinId).toBeTruthy();

    // 1. El propio creador consulta el pin: ve coordenadas exactas e isLocationApproximate: false
    const ownerDetail = await api()
      .get(`/api/pins/${pinId}`)
      .set('Authorization', `Bearer ${homeowner.accessToken}`);
    expect(ownerDetail.status).toBe(200);
    const ownerPin = ownerDetail.body.data.pin;
    expect(ownerPin.pickupMode).toBe('domicilio');
    expect(ownerPin.isLocationApproximate).toBe(false);
    expect(ownerPin.lat).toBeCloseTo(exactLat, 4);
    expect(ownerPin.lng).toBeCloseTo(exactLng, 4);
    expect(ownerPin.homeLogistics?.floorNumber).toBe(3);
    expect(ownerPin.homeLogistics?.transportSize).toBe('dos_personas');

    // 2. Un tercero consulta el pin sin reservarlo: ve ubicaciÃ³n aproximada y coordenadas desplazadas
    const neighborDetail = await api()
      .get(`/api/pins/${pinId}`)
      .set('Authorization', `Bearer ${neighbor.accessToken}`);
    expect(neighborDetail.status).toBe(200);
    const neighborPin = neighborDetail.body.data.pin;
    expect(neighborPin.isLocationApproximate).toBe(true);
    const diffLat = Math.abs(neighborPin.lat - exactLat);
    const diffLng = Math.abs(neighborPin.lng - exactLng);
    expect(diffLat > 0.0001 || diffLng > 0.0001).toBe(true);
  });

  it('revela la ubicaciÃ³n exacta de un pin en domicilio Ãºnicamente tras reservarlo', async () => {
    const author = await registerAndLogin('home-author');
    const reserver = await registerAndLogin('home-reserver');

    const exactLat = 41.39;
    const exactLng = 2.165;

    const createRes = await api()
      .post('/api/pins')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        category: 'armario',
        title: 'Armario ropero',
        lat: exactLat,
        lng: exactLng,
        pickupMode: 'domicilio',
        homeLogistics: {
          transportSize: 'furgoneta',
          hasElevator: false,
          isDisassembled: true,
          needsHelpCarrying: false,
        },
      });

    expect([200, 201], `Crear pin armario fallÃ³: ${JSON.stringify(createRes.body)}`).toContain(createRes.status);
    const pinId = extractPinId(createRes.body)!;

    // Antes de reservar: aproximado
    const preReserve = await api()
      .get(`/api/pins/${pinId}`)
      .set('Authorization', `Bearer ${reserver.accessToken}`);
    expect(preReserve.body.data.pin.isLocationApproximate).toBe(true);

    // Reservar
    const reserveRes = await api()
      .post(`/api/pins/${pinId}/reserve`)
      .set('Authorization', `Bearer ${reserver.accessToken}`);
    expect(reserveRes.status).toBe(200);

    // Tras reservar: coordenadas exactas reveladas
    const postReserve = await api()
      .get(`/api/pins/${pinId}`)
      .set('Authorization', `Bearer ${reserver.accessToken}`);
    expect(postReserve.status).toBe(200);
    expect(postReserve.body.data.pin.isLocationApproximate).toBe(false);
    expect(postReserve.body.data.pin.lat).toBeCloseTo(exactLat, 4);
    expect(postReserve.body.data.pin.lng).toBeCloseTo(exactLng, 4);
  });

  it('valida el esquema Zod rechazando modo domicilio sin logÃ­stica o con dimensiones invÃ¡lidas', async () => {
    const user = await registerAndLogin('schema-val');

    // 1. Falta homeLogistics cuando pickupMode = 'domicilio'
    const missingLogistics = await api()
      .post('/api/pins')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        category: 'mesa',
        title: 'Mesa',
        lat: 41.38,
        lng: 2.16,
        pickupMode: 'domicilio',
      });
    expect(missingLogistics.status).toBe(400);

    // 2. Dimensiones negativas o fuera de rango
    const invalidDims = await api()
      .post('/api/pins')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        category: 'mesa',
        title: 'Mesa',
        lat: 41.38,
        lng: 2.16,
        pickupMode: 'domicilio',
        homeLogistics: {
          transportSize: 'coche',
          widthCm: -50,
        },
      });
    expect(invalidDims.status).toBe(400);
  });
});
