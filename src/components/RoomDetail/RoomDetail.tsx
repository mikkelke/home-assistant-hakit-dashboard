import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@iconify/react';
import type { RoomDetailProps } from '../../types';
import { resolveRoomActiveReason } from '../../utils/roomActiveReason';
import { SonosPlayer, TVCard } from '../MediaPlayer';
import { TonightCard } from '../AC';
import { CoverCard } from '../Cover';
import { VacuumCard, RoomCleaningToggle } from '../Vacuum';
import { LightCard } from '../Light';
import { WakeupAlarm } from '../Alarm';
import { IntercomCard } from '../Intercom';
import { WasherCard } from '../Washer';
import { DishwasherCard } from '../Dishwasher';
import { DryerCard } from '../Dryer';
import { CookCard } from '../Cook/CookCard';
import { CoffeeCard } from '../Coffee/CoffeeCard';
import { isEventful } from '../../coffee/model';
import { useCoffeeState } from '../../coffee/useCoffee';
import { RoomClimateHeader } from './RoomClimateHeader';
import { useExitGhost } from '../../hooks/useExitGhost';
import { RoomTodo } from './RoomTodo';
import { TerraceSection } from './TerraceSection';
import { ROBOT_CLEAN_PREFIX, VACUUM_ENTITY, roomThermostat } from '../../config/entities';
import { asleepAreaIds, roomGlow, roomLightIds } from '../../home/roomAmbient';
import { useSwipeToClose } from '../../hooks';
import { useTrackedEntities } from '../../hooks/useTrackedEntities';
import './RoomDetail.css';

/** hvac_mode values that mean the whole-apartment thermostat isn't calling for heat at all. */

export function RoomDetail({
  area,
  entities: demoEntities,
  hassUrl,
  callService,
  onClose,
  isMobile,
  autoOpenClimate,
  onAutoOpenClimateHandled,
  scrollToSection,
  onScrollToSectionHandled,
  onOpenCoffee,
  onOpenCook,
}: RoomDetailProps) {
  // The panel's own subscription: what it reads (players, thermostats, the roof station) stops counting
  // for the grid once it closes.
  const tracked = useTrackedEntities();
  const entities = demoEntities ?? tracked;
  const areaName = area.name.toLowerCase().replace(/\s+/g, '_');

  // Rows remember their open state in localStorage; a closed panel should reopen tidy.
  useEffect(
    () => () => {
      try {
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const key = window.localStorage.key(i);
          if (key && /^(lightcard|covercard|heatcard|wakeupalarm|tvcard|sonoscard|robercard)-collapsed/.test(key)) {
            window.localStorage.setItem(key, 'true');
          }
        }
      } catch {
        /* storage unavailable */
      }
    },
    []
  );
  const formatName = (text: string) => text.replace(/\b(\p{L})(\p{L}*)/gu, (_, a, b) => a.toUpperCase() + b.toLowerCase());

  // Use standardized swipe-to-close hook
  const { handleTouchStart, handleTouchMove, handleTouchEnd } = useSwipeToClose(onClose);

  // One-shot scroll to a part of the room, asked for by whatever opened it (the weather sheet's Ice bath chip). Nothing
  // scrolls on an ordinary open, so the Sonos stays first.
  const contentRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useExitGhost(panelRef);
  const terraceRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (scrollToSection !== 'terrace') return;
    const content = contentRef.current;
    const target = terraceRef.current;
    if (content && target) {
      content.scrollTo({ top: content.scrollTop + target.getBoundingClientRect().top - content.getBoundingClientRect().top - 4 });
    }
    onScrollToSectionHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onScrollToSectionHandled is re-created each render; only the request matters here
  }, [scrollToSection]);

  // Get room-specific entities
  const presenceSensor = `binary_sensor.${areaName}_active`;

  const humiditySensor = `sensor.${areaName}_humidity`;
  const climateSensor = `climate.${areaName}_thermostat`;

  const mediaSensor = `media_player.${areaName}`;
  const coverId = `cover.${areaName}_blind`;
  const cleaningToggleId = `${ROBOT_CLEAN_PREFIX}${areaName}`;

  const presence = entities?.[presenceSensor]?.state === 'on';
  // The header carries the same glow as the room's card.
  const asleep = asleepAreaIds(entityId => entities?.[entityId]?.state).has(area.area_id);
  const glow = asleep ? null : roomGlow(roomLightIds(area.name).map(entityId => entities?.[entityId]));
  const presenceReason = resolveRoomActiveReason(entities?.[presenceSensor], entities);
  const humidity = entities?.[humiditySensor]?.state;
  const climate = entities?.[climateSensor];
  // RoomClimateHeader already shows humidity (feel sensor or thermostat, incl. a shared one) - the
  // standalone card below must not duplicate it for rooms whose only thermostat is shared.
  const climateHeaderThermostat = roomThermostat(area.area_id);
  const hasSharedOrOwnThermostat = !!climateHeaderThermostat && !!entities?.[climateHeaderThermostat.entityId];
  const hasFeelSensor = !!entities?.[`sensor.${areaName}_feel`];
  const mediaPlayer = entities?.[mediaSensor];
  const cover = entities?.[coverId];
  const cleaningToggle = entities?.[cleaningToggleId];

  const isBedroom = area.name.toLowerCase() === 'bedroom';
  // Winter/summer gate for the bedroom's climate-card slot: the whole-apartment thermostat
  // calling for heat means floor heating (HeatCard); otherwise it's AC-advisory season
  // (TonightCard, which self-gates further) — the bedroom never shows both.
  const isHallway = area.name.toLowerCase() === 'hallway';
  const isRooftop = area.area_id === 'rooftop' || area.name.toLowerCase().replace(/\s+/g, '_') === 'rooftop';
  const isLivingRoom = area.name.toLowerCase() === 'living room' || area.name.toLowerCase() === 'living_room';
  const isGuestBathroom = areaName === 'guest_bathroom';
  const isKitchen = areaName === 'kitchen';
  const washerStateEntity = entities?.['sensor.washer_state'];
  const dryerStateEntity = entities?.['sensor.dryer_state'];
  const dishwasherStateEntity = entities?.['sensor.dishwasher_state'];
  const vacuum = entities?.[VACUUM_ENTITY];
  // Coffee sits above the Kitchen's lights and Rober2 on an ordinary day, and first while a brew runs or waits.
  const coffee = useCoffeeState();
  const coffeeFirst = isKitchen && coffee != null && isEventful(coffee.phase);

  // Rooftop: keep the Sonos on / exempt from follow-me muting while docked.
  // Rendered as a row inside the Sonos card (user 2026-08-07), not a standalone toggle.
  const keepSpeakerOnId = 'input_boolean.rooftop_keep_speaker_on';

  // TV entities
  const bedroomTv = entities?.['media_player.bedroom_tv'];
  const livingRoomTv = entities?.['media_player.living_room_tv'];

  // Check if living room TV is using Sonos (hide Sonos when TV is using it)
  const isLivingRoomTvOn =
    livingRoomTv &&
    (livingRoomTv.state === 'on' || livingRoomTv.state === 'playing' || livingRoomTv.state === 'paused' || livingRoomTv.state === 'idle');
  const livingRoomSonosSource = typeof mediaPlayer?.attributes?.source === 'string' ? mediaPlayer.attributes.source : '';
  const isTvUsingSonos = isLivingRoom && isLivingRoomTvOn && livingRoomSonosSource.toLowerCase().includes('tv');
  const shouldShowSonos = !isTvUsingSonos;

  // Room info entities

  return (
    <div
      ref={panelRef}
      className={`room-detail ${isMobile ? 'mobile' : 'desktop'}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div className='room-detail-header'>
        {glow && (
          <i className='room-detail-glow' style={{ '--g': glow.rgb.join(' '), '--ga': glow.alpha } as CSSProperties} aria-hidden='true' />
        )}
        <div className='room-detail-title'>
          <h2>{formatName(area.name)}</h2>
          {presence && (
            <span className='presence-badge'>
              {presenceReason && <Icon icon={presenceReason.icon} />}
              Occupied
            </span>
          )}
        </div>
        {/* Climate chip: icon + temperature, colour carries the comfort word. Tap opens the full
            picture (numbers, chips, the heating target) in a bottom sheet. Hides itself for areas
            with neither a feel sensor nor a thermostat (rooftop, technical room). */}
        <RoomClimateHeader
          key={area.area_id}
          roomName={formatName(area.name)}
          entities={entities}
          areaId={area.area_id}
          callService={callService}
          autoOpen={autoOpenClimate}
          onAutoOpenHandled={onAutoOpenClimateHandled}
        />
        {/* Phone: close moves to a floating thumb-reach button (below) so this row stays one line. */}
        {!isMobile && (
          <button className='close-button' onClick={onClose} aria-label='Close'>
            <Icon icon='mdi:close' />
          </button>
        )}
      </div>

      <div className='room-detail-content' ref={contentRef}>
        <RoomTodo areaId={area.area_id} />

        {coffeeFirst && <CoffeeCard onOpenStage={onOpenCoffee} />}
        {isKitchen && <CookCard onOpenStage={onOpenCook} />}

        {/* Building Access (Hallway) */}
        {isHallway && <IntercomCard entities={entities} callService={callService} showHeader={true} />}

        {/* Sonos Player - MOST IMPORTANT, at the top */}
        {/* Hide living room Sonos when TV is using it */}
        {mediaPlayer && shouldShowSonos && (
          <SonosPlayer
            entityId={mediaSensor}
            entities={entities}
            hassUrl={hassUrl}
            callService={callService}
            keepPlayingEntityId={isRooftop ? keepSpeakerOnId : undefined}
            dockedEntityId={isRooftop ? 'binary_sensor.rooftop_charging' : undefined}
          />
        )}

        {/* Terrace (Rooftop): the ice bath, the roof station's air and wind - under the Sonos, which stays first. A request
            for it opens it, whether the device keeps it folded or not. */}
        {isRooftop && <TerraceSection entities={entities} ref={terraceRef} requested={scrollToSection === 'terrace'} />}

        {/* TV Card (Bedroom and Living Room) */}
        {isBedroom && bedroomTv && (
          <TVCard
            entityId='media_player.bedroom_tv'
            entities={entities}
            hassUrl={hassUrl}
            callService={callService}
            appleRemoteEntityId='remote.bedroom_apple_tv'
            appleMediaPlayerEntityId='media_player.bedroom_apple_tv'
            appleCommandScriptEntityId='script.bedroom_apple_tv_command'
          />
        )}
        {isLivingRoom && livingRoomTv && (
          <TVCard
            entityId='media_player.living_room_tv'
            entities={entities}
            hassUrl={hassUrl}
            callService={callService}
            showTvLift={true}
            tvLiftSelectEntityId='select.living_room_tv_lift_position'
            appleRemoteEntityId='remote.living_room_apple_tv'
            appleMediaPlayerEntityId='media_player.living_room_apple_tv'
            appleTvSourceName='HDMI2'
            appleCommandScriptEntityId='script.living_room_apple_tv_command'
            chromecastEntityId='media_player.living_room_cast'
            chromecastSourceName='HDMI1'
            wirelessUsbCSourceName='HDMI4'
          />
        )}

        {/* Bedroom: the Tonight card (A/C plan + its only control) sits directly under the header's
            climate line so the two read as one system; it self-gates to the unit being plugged
            in / AC season. */}
        {isBedroom && <TonightCard entities={entities} callService={callService} />}

        {/* Washer (Guest Bathroom) */}
        {isGuestBathroom && washerStateEntity && <WasherCard entities={entities} callService={callService} />}

        {/* Dryer (Guest Bathroom) */}
        {isGuestBathroom && dryerStateEntity && <DryerCard entities={entities} callService={callService} />}

        {/* Dishwasher (Kitchen) */}
        {isKitchen && dishwasherStateEntity && <DishwasherCard entities={entities} callService={callService} />}

        {/* Wake-up Alarm (Bedroom) */}
        <WakeupAlarm areaName={area.name} entities={entities} callService={callService} />

        {isKitchen && !coffeeFirst && <CoffeeCard onOpenStage={onOpenCoffee} />}

        {/* Light Controls (bedroom moves this below the blind - see the Light Controls line after Cover) */}
        {!isBedroom && <LightCard areaName={area.name} entities={entities} callService={callService} />}

        {/* Cover/Blinds Card */}
        {cover && <CoverCard areaName={area.name} entities={entities} callService={callService} />}

        {/* Light Controls (Bedroom only - below the blind) */}
        {isBedroom && <LightCard areaName={area.name} entities={entities} callService={callService} />}

        {/* Vacuum Card - only in Kitchen where it lives */}
        {isKitchen && vacuum && <VacuumCard entities={entities} callService={callService} />}

        {/* Room Cleaning Toggle - for rooms that have it */}
        {cleaningToggle && <RoomCleaningToggle areaName={area.name} entities={entities} callService={callService} />}

        {/* Humidity (only when RoomClimateHeader isn't already showing one, incl. via a shared
            thermostat) */}
        {!climate && !hasSharedOrOwnThermostat && !hasFeelSensor && humidity && (
          <div className='room-stat-card'>
            <Icon icon='mdi:water-percent' />
            <span className='stat-value'>{humidity}%</span>
            <span className='stat-label'>Humidity</span>
          </div>
        )}
      </div>

      {/* Phone: floating close, thumb-reachable bottom-right. A lower z-index than any sheet
          overlay (see Appliance.css/FireSafety.css) so an open sheet already covers it. */}
      {isMobile &&
        createPortal(
          <button type='button' className='room-detail-floating-close' onClick={onClose} aria-label='Close'>
            <Icon icon='mdi:close' />
          </button>,
          document.body
        )}
    </div>
  );
}
