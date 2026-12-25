import { describe, expect, it } from 'vitest';
import {
  CITY_CLIMATE,
  CITY_CLIMATE_SOURCE_NOTE,
  CITY_CLIMATE_WITH_SNOW_WIND,
  CITY_CLIMATE_WITH_SP131,
  cityClimateGsop,
  cityGsop,
  citySeismicityLabel,
  citySeismicityNote,
  effectiveSeismicityPoints,
  findCityClimate,
  searchCityClimate,
} from '../src/core/norms/cityClimate';
import { SP20_CITY_REGIONS } from '../src/core/norms/sp20Regions';
import { SP131_2025_CITIES } from '../src/core/field/buildingModules';
import { calculateSnowWindAndFloorLoads } from '../src/core/structural/loadsAndElements';
import { calculateSeismicLoadSp14 } from '../src/core/structural/seismicSp14';
import { calculateRoomHeatLossAndRadiators } from '../src/core/field/heatLossRadiators';
import { calculateWinterWireHeatingPnsv } from '../src/core/field/materialNorms';

describe('климатический справочник по городам', () => {
  it('объединяет СП 20, СП 131 и сейсмичность без дублей', () => {
    expect(CITY_CLIMATE.length).toBeGreaterThanOrEqual(SP20_CITY_REGIONS.length);
    expect(CITY_CLIMATE.length).toBeGreaterThanOrEqual(SP131_2025_CITIES.length);
    expect(new Set(CITY_CLIMATE.map(city => city.id)).size).toBe(CITY_CLIMATE.length);
    for (const city of SP20_CITY_REGIONS) {
      expect(CITY_CLIMATE.filter(record => record.sp20Id === city.id)).toHaveLength(1);
    }
    for (const city of SP131_2025_CITIES) {
      expect(CITY_CLIMATE.filter(record => record.sp131Id === city.id)).toHaveLength(1);
    }
    expect(CITY_CLIMATE_WITH_SNOW_WIND.every(city => city.sgKPa !== undefined && city.w0KPa !== undefined)).toBe(true);
    expect(CITY_CLIMATE_WITH_SP131.every(city => city.t5_092C !== undefined && city.zOt8Days !== undefined)).toBe(true);
    expect(CITY_CLIMATE_WITH_SP131.length).toBe(SP131_2025_CITIES.length);
    expect(CITY_CLIMATE_SOURCE_NOTE).toContain('СП 131.13330.2025');
    expect(CITY_CLIMATE_SOURCE_NOTE).toContain('СП 20.13330.2016');
    expect(CITY_CLIMATE_SOURCE_NOTE).toContain('СП 14.13330.2018');
  });

  it('содержит Москву, Санкт-Петербург, Сочи, Камчатку и Якутск с корректными параметрами', () => {
    const moscow = findCityClimate('moscow')!;
    expect(moscow.name).toBe('Москва');
    expect(moscow.snowRegion).toBe('III');
    expect(moscow.sgKPa).toBe(1.5);
    expect(moscow.windRegion).toBe('I');
    expect(moscow.w0KPa).toBe(0.23);
    expect(moscow.seismicityPoints).toBe(6);
    expect(effectiveSeismicityPoints(moscow)).toBe(7);
    expect(citySeismicityLabel(moscow.seismicityPoints)).toBe('≤ 6');
    expect(citySeismicityNote(moscow)).toContain('≤ 6');
    expect(moscow.t5_092C).toBe(-23);
    expect(moscow.zOt8Days).toBe(202);
    expect(moscow.tOt8C).toBe(-1.7);
    expect(moscow.gsop8At20C).toBeCloseTo((20 - (-1.7)) * 202, 6);
    expect(moscow.gsop10At20C).toBeCloseTo((20 - (-0.8)) * 220, 6);
    expect(moscow.humidityZone).toBe('normal');

    const spb = findCityClimate('sankt-peterburg')!;
    expect(spb.snowRegion).toBe('III');
    expect(spb.windRegion).toBe('II');
    expect(spb.w0KPa).toBe(0.3);
    expect(spb.t5_092C).toBe(-23);

    const sochi = findCityClimate('sochi')!;
    expect(sochi.snowRegion).toBe('II');
    expect(sochi.windRegion).toBe('IV');
    expect(sochi.t5_092C).toBe(-2);
    expect(sochi.zOt8Days).toBe(85);
    expect(sochi.tOt8C).toBe(6.6);
    expect(sochi.seismicityPoints).toBe(8);

    const kamchatka = findCityClimate('petropavlovsk-kamchatsky')!;
    expect(kamchatka.snowRegion).toBe('VII');
    expect(kamchatka.sgKPa).toBe(3.5);
    expect(kamchatka.windRegion).toBe('VII');
    expect(kamchatka.w0KPa).toBe(0.85);
    expect(kamchatka.t5_092C).toBe(-16);
    expect(kamchatka.seismicityPoints).toBe(9);
    expect(effectiveSeismicityPoints(kamchatka)).toBe(9);
    expect(citySeismicityNote(kamchatka)).toContain('9 баллов');

    const yakutsk = findCityClimate('yakutsk')!;
    expect(yakutsk.snowRegion).toBe('II');
    expect(yakutsk.windRegion).toBe('I');
    expect(yakutsk.t5_092C).toBe(-51);
    expect(yakutsk.zOt8Days).toBe(249);
    expect(yakutsk.tOt8C).toBe(-19.9);
    expect(yakutsk.gsop8At20C).toBeCloseTo((20 + 19.9) * 249, 6);
  });

  it('сопоставляет псевдонимы СП 131 и ищет по названию и региону', () => {
    const gorno = findCityClimate('gorno-altaysk')!;
    expect(gorno.name).toBe('Горно-Алтайск');
    expect(gorno.t5_092C).toBe(-31);
    expect(gorno.snowRegion).toBe('IV');
    expect(gorno.altName).toContain('Кызыл-Озек');
    expect(searchCityClimate('Кызыл-Озек').map(city => city.id)).toContain('gorno-altaysk');
    expect(searchCityClimate('Горно-Алтайск').map(city => city.id)).toContain('gorno-altaysk');

    const magas = findCityClimate('magas')!;
    expect(magas.name).toBe('Магас');
    expect(magas.t5_092C).toBe(-14);
    expect(magas.seismicityPoints).toBe(8);
    expect(searchCityClimate('Назрань').map(city => city.id)).toContain('magas');

    expect(searchCityClimate('новосиб').map(city => city.name)).toContain('Новосибирск');
    expect(searchCityClimate('крым').length).toBeGreaterThan(0);
    expect(searchCityClimate('').length).toBe(CITY_CLIMATE.length);
  });

  it('корректно показывает неполные данные для городов только СП 20 или только СП 131', () => {
    const bratsk = findCityClimate('btk')!;
    expect(bratsk.name).toBe('Братск');
    expect(bratsk.t5_092C).toBe(-38);
    expect(bratsk.sgKPa).toBeUndefined();
    expect(bratsk.w0KPa).toBeUndefined();
    expect(bratsk.seismicityPoints).toBe(7);

    const magnitogorsk = findCityClimate('magnitogorsk')!;
    expect(magnitogorsk.snowRegion).toBe('III');
    expect(magnitogorsk.windRegion).toBe('III');
    expect(magnitogorsk.t5_092C).toBeUndefined();
    expect(magnitogorsk.seismicityPoints).toBe(6);
  });

  it('считает ГСОП и подставляет параметры города в расчёты без потери ручной правки', () => {
    expect(cityGsop(-1.7, 202)).toBeCloseTo(4383.4, 6);
    expect(cityGsop(6.6, 85)).toBeCloseTo(1139, 6);
    const moscow = findCityClimate('moscow')!;
    expect(cityClimateGsop(moscow, 20, 8)).toBeCloseTo(4383.4, 6);
    expect(cityClimateGsop(moscow, 20, 10)).toBeCloseTo((20 - (-0.8)) * 220, 6);

    const snowWind = calculateSnowWindAndFloorLoads({
      snowSgKPa: moscow.sgKPa!,
      snowMu: 1,
      windW0KPa: moscow.w0KPa!,
      windKHeight: 1,
      windAeroC: 1.4,
      slabThicknessMm: 200,
      floorFinishKPa: 1.5,
      liveFloorKPa: 2,
      floorCount: 5,
      tributaryAreaM2: 36,
    });
    expect(snowWind.snowDesignKPa).toBeCloseTo(1.5 * 1.4, 6);
    expect(snowWind.windDesignKPa).toBeCloseTo(0.23 * 1.4 * 1.4, 6);
    // Ручная правка после подстановки: увеличенный Sg даёт больший снег.
    const manual = calculateSnowWindAndFloorLoads({
      snowSgKPa: 2.0,
      snowMu: 1,
      windW0KPa: moscow.w0KPa!,
      windKHeight: 1,
      windAeroC: 1.4,
      slabThicknessMm: 200,
      floorFinishKPa: 1.5,
      liveFloorKPa: 2,
      floorCount: 5,
      tributaryAreaM2: 36,
    });
    expect(manual.snowDesignKPa).toBeCloseTo(2.0 * 1.4, 6);

    const kamchatka = findCityClimate('petropavlovsk-kamchatsky')!;
    const seismic = calculateSeismicLoadSp14({
      seismicityPoints: effectiveSeismicityPoints(kamchatka),
      soilCategory: 'II',
      buildingType: 'frame-rc',
      floorCount: 5,
      floorHeightM: 3,
      floorWeightKN: 500,
    });
    expect(seismic.seismicityPoints).toBe(9);
    expect(seismic.coefficientK).toBeCloseTo(0.4, 6);

    const heat = calculateRoomHeatLossAndRadiators({
      outdoorTempC: moscow.t5_092C!,
      wallResistanceM2KPerW: 3.2,
      windowResistanceM2KPerW: 0.56,
      roofResistanceM2KPerW: 4.6,
      supplyTempC: 95,
      returnTempC: 85,
      heaterKind: 'bi-metal',
      reservePercent: 15,
      rooms: [{
        id: 'r1', name: '101', indoorTempC: 20, volumeM3: 48, wallAreaM2: 14, windowAreaM2: 3.2,
        roofAreaM2: 24, infiltrationAch: 0.3, ventilationAch: 1,
      }],
    });
    expect(heat.rooms[0].deltaTC).toBeCloseTo(20 - (-23), 6);

    const yakutsk = findCityClimate('yakutsk')!;
    const pnsv = calculateWinterWireHeatingPnsv({
      concreteVolumeM3: 20,
      specificPowerWPerM3: 600,
      stepVoltageV: 65,
      outdoorTempC: yakutsk.t5_092C,
    });
    expect(pnsv.outdoorTempC).toBe(-51);
    expect(pnsv.steps[0].stepTitle).toBe('Расчётная температура наружного воздуха');
    expect(pnsv.warnings.some(warning => warning.includes('ТТК'))).toBe(true);
    const pnsvNoTemp = calculateWinterWireHeatingPnsv({ concreteVolumeM3: 20, specificPowerWPerM3: 600, stepVoltageV: 65 });
    expect(pnsvNoTemp.outdoorTempC).toBeUndefined();
    expect(pnsvNoTemp.steps).toHaveLength(3);
  });
});
