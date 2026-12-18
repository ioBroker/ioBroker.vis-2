import React from 'react';

import { IconPlayPause } from '@iobroker/gui-components';

import {
    MusicNoteOutlined as MediaIcon,
    Repeat as RepeatIcon,
    RepeatOne as RepeatOneIcon,
    Shuffle as ShuffleIcon,
    SkipNext as NextIcon,
    SkipPrevious as PreviousIcon,
    Stop as StopIcon,
    VolumeOff as MutedIcon,
    VolumeUp as VolumeIcon,
} from '@mui/icons-material';

import { Types } from '../Base/deviceTypes';

import FatSlider from '../Base/controls/FatSlider';
import { asNumber, asText } from '../Base/controls/stateValue';
import { defineDeviceWidget, type DeviceContext, type StandardRxData } from '../Base/defineDeviceWidget';
import { limitsOf } from '../Base/limits';
import { withAlpha } from '../Base/controls/colorUtils';
import { typedSize } from '../Base/widgetCss';

interface MediaRxData extends StandardRxData {
    /** What is playing */
    oidTitle?: string;
    oidArtist?: string;
    oidAlbum?: string;
    /** The picture of the album, as an address or as a `data:image/...` */
    oidCover?: string;
    /** The buttons; a player that has only `oid` is started and stopped with that one */
    oidPlay?: string;
    oidPause?: string;
    oidNext?: string;
    oidPrev?: string;
    oidStop?: string;
    /** A boolean */
    oidShuffle?: string;
    /** 0 is off, 1 repeats the track, 2 the whole list */
    oidRepeat?: string;
    /** How loud it is */
    oidVolume?: string;
    oidMute?: string;
    /** How long the track is and how far it has come, both in seconds */
    oidDuration?: string;
    oidElapsed?: string;
    min?: number | string;
    max?: number | string;
    /** Sizes in px; empty leaves them as the set has them */
    mediaTitleSize?: number | string;
    mediaArtistSize?: number | string;
    mediaAlbumSize?: number | string;
    mediaButtonSize?: number | string;
}

/** Whether the player is playing, out of whatever its state carries */
function isPlaying(context: DeviceContext<MediaRxData>): boolean {
    const raw = context.valueOf('oid');
    if (typeof raw === 'boolean') {
        return raw;
    }
    const text = asText(raw).toLowerCase();
    // players say this in words as often as in booleans, and they say it in three or four of them
    return text === 'play' || text === 'playing' || text === '1' || text === 'true';
}

/** A length in seconds as `3:07` */
function asTime(seconds: number | null): string {
    if (seconds === null || seconds < 0) {
        return '';
    }
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${(whole % 60).toString().padStart(2, '0')}`;
}

/**
 * The player: what is playing, and the four buttons one reaches for.
 *
 * Which of them a given player has is its own business - some have one state that is play and pause
 * at once, some have a button per action - so every one of them is a field and the card shows what it
 * was given. A player without a next button simply has none.
 *
 * The cover, where there is one, is what the card is mostly made of: a title in twelve point tells
 * you what is playing, a cover tells you across the room.
 */
const mediaDevice = defineDeviceWidget<MediaRxData>({
    name: 'Media',
    label: 'widget_media',
    help: 'help_media',
    picture: {
        glyph:
            '<circle cx="8" cy="17.5" r="3" stroke-width="2"/>' +
            '<path d="M11 17.5V5l9-2v12.5" stroke-width="2" stroke-linejoin="round"/>' +
            '<circle cx="17" cy="15.5" r="3" stroke-width="2"/>',
        value: 'Titel',
        slider: true,
    },
    prev:
        '<svg viewBox="0 0 32 32" width="28" height="28" fill="none">' +
        '<circle cx="10" cy="23" r="4" stroke="currentColor" stroke-width="2.5"/>' +
        '<path d="M14 23V7l12-2.5V19" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>' +
        '<circle cx="22" cy="19" r="4" stroke="currentColor" stroke-width="2.5"/></svg>',
    deviceTypes: [Types.media],
    wizard: {
        states: {
            oid: 'STATE',
            oidTitle: 'TITLE',
            oidArtist: 'ARTIST',
            oidAlbum: 'ALBUM',
            oidCover: 'COVER',
            oidPlay: 'PLAY',
            oidPause: 'PAUSE',
            oidStop: 'STOP',
            oidPrev: 'PREV',
            oidNext: 'NEXT',
            oidShuffle: 'SHUFFLE',
            oidRepeat: 'REPEAT',
            oidVolume: 'VOLUME',
            oidMute: 'MUTE',
            oidElapsed: 'ELAPSED',
            oidDuration: 'DURATION',
        },
    },
    fields: [
        { name: 'oid', type: 'id', label: 'oid_media_state' },
        { name: 'oidTitle', type: 'id', label: 'oid_title' },
        { name: 'oidArtist', type: 'id', label: 'oid_artist' },
        { name: 'oidAlbum', type: 'id', label: 'oid_album' },
        { name: 'oidCover', type: 'id', label: 'oid_cover' },
        { name: 'oidPlay', type: 'id', label: 'oid_play' },
        { name: 'oidPause', type: 'id', label: 'oid_pause_media' },
        { name: 'oidStop', type: 'id', label: 'oid_stop' },
        { name: 'oidPrev', type: 'id', label: 'oid_previous' },
        { name: 'oidNext', type: 'id', label: 'oid_next' },
        { name: 'oidShuffle', type: 'id', label: 'oid_shuffle' },
        { name: 'oidRepeat', type: 'id', label: 'oid_repeat' },
        { name: 'oidVolume', type: 'id', label: 'oid_volume' },
        { name: 'oidMute', type: 'id', label: 'oid_mute' },
        { name: 'oidElapsed', type: 'id', label: 'oid_elapsed' },
        { name: 'oidDuration', type: 'id', label: 'oid_duration' },
        { name: 'min', type: 'number', label: 'min', hidden: '!data.oidVolume' },
        { name: 'max', type: 'number', label: 'max', hidden: '!data.oidVolume' },
        // on a wall panel in full HD the sizes of a phone are small
        { name: 'mediaTitleSize', type: 'number', label: 'media_title_size', min: 6, max: 200 },
        { name: 'mediaArtistSize', type: 'number', label: 'media_artist_size', min: 6, max: 200 },
        {
            name: 'mediaAlbumSize',
            type: 'number',
            label: 'media_album_size',
            min: 6,
            max: 200,
            hidden: '!data.oidAlbum',
        },
        { name: 'mediaButtonSize', type: 'number', label: 'media_button_size', min: 16, max: 200 },
    ],
    tile: { columns: 6, rows: 4, minColumns: 4, minRows: 3 },
    markerShape: 'icon',
    // four buttons and a volume slider do not fit on a coin
    popup: true,
    render: context => {
        const { data, accents, theme, t } = context;

        const playing = isPlaying(context);
        const title = asText(context.valueOf('oidTitle'));
        const artist = asText(context.valueOf('oidArtist'));
        const album = data.oidAlbum ? asText(context.valueOf('oidAlbum')) : '';
        const cover = asText(context.valueOf('oidCover'));
        const muted = data.oidMute ? !!context.valueOf('oidMute') : false;
        const shuffle = data.oidShuffle ? !!context.valueOf('oidShuffle') : false;
        const repeat = data.oidRepeat ? (asNumber(context.valueOf('oidRepeat')) ?? 0) : 0;

        const titleSize = typedSize(data.mediaTitleSize);
        const artistSize = typedSize(data.mediaArtistSize);
        const albumSize = typedSize(data.mediaAlbumSize);
        // the buttons as they were: 32 pixels with an icon of 18, the play button 40 with one of 24
        const buttonSize = typedSize(data.mediaButtonSize) ?? 32;
        const iconSize = Math.round(buttonSize * 0.5625);
        const bigSize = Math.round(buttonSize * 1.25);
        const bigIconSize = Math.round(buttonSize * 0.75);

        const volume = asNumber(context.valueOf('oidVolume'));
        const volumeLimits = limitsOf(context, 'oidVolume');

        const elapsed = asNumber(context.valueOf('oidElapsed'));
        const duration = asNumber(context.valueOf('oidDuration'));
        const progress = elapsed !== null && duration ? Math.max(0, Math.min(100, (elapsed / duration) * 100)) : null;

        const accent = playing ? accents.blue : accents.off;

        /** Play or pause, with whatever states this player was given */
        const togglePlay = (): void => {
            if (playing && data.oidPause) {
                context.setValue(data.oidPause, true);
            } else if (!playing && data.oidPlay) {
                context.setValue(data.oidPlay, true);
            } else if (data.oid) {
                // one state for both: a boolean is turned round, a word is written as a word
                const raw = context.valueOf('oid');
                context.setValue(data.oid, typeof raw === 'boolean' ? !playing : playing ? 'pause' : 'play');
            }
        };

        /** `big` is the play button; `lit` is a small one that is switched on, like shuffle */
        const round = (
            icon: React.ReactNode,
            onClick: () => void,
            big?: boolean,
            lit?: boolean,
        ): React.JSX.Element => {
            // a switch that is on says so also while the player is paused
            const color = big ? accent : accents.blue;
            return (
                <button
                    type="button"
                    disabled={context.editMode}
                    onClick={onClick}
                    style={{
                        width: big ? bigSize : buttonSize,
                        height: big ? bigSize : buttonSize,
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: '50%',
                        border: `1px solid ${big || lit ? color : theme.palette.divider}`,
                        background: big || lit ? withAlpha(color, 0.133) : 'transparent',
                        transition: 'background 0.3s, border-color 0.3s, color 0.3s',
                        color: big || lit ? color : theme.palette.text.secondary,
                        cursor: context.editMode ? undefined : 'pointer',
                        padding: 0,
                    }}
                >
                    <span
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: big ? bigIconSize : iconSize,
                            height: big ? bigIconSize : iconSize,
                        }}
                    >
                        {icon}
                    </span>
                </button>
            );
        };

        /** An icon of MUI is 24 pixels by itself: in a smaller box it sticks out to the right and below (#757) */
        const fill: React.CSSProperties = { width: '100%', height: '100%' };

        return {
            accent,
            active: false,
            icon: <MediaIcon style={{ width: '100%', height: '100%' }} />,
            // the title is what the card is about; the artist rides under it
            value: titleSize ? (
                <span style={{ fontSize: titleSize }}>{title || t('media_nothing')}</span>
            ) : (
                title || t('media_nothing')
            ),
            valueColor: title ? theme.palette.text.primary : theme.palette.text.disabled,
            // and the album under the artist, a little quieter
            label:
                artist || album ? (
                    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        {artist ? (
                            <span style={{ fontSize: artistSize, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {artist}
                            </span>
                        ) : null}
                        {album ? (
                            <span
                                style={{
                                    fontSize: albumSize ?? '0.9em',
                                    opacity: 0.8,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {album}
                            </span>
                        ) : null}
                    </span>
                ) : undefined,
            stateText: [title, artist].filter(part => part).join(' · ') || t('media_nothing'),
            body:
                context.layout === 'default' && cover ? (
                    <div
                        style={{
                            width: '100%',
                            height: '100%',
                            borderRadius: 8,
                            overflow: 'hidden',
                            display: 'flex',
                        }}
                    >
                        <img
                            src={cover}
                            alt=""
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                    </div>
                ) : null,
            footer:
                context.layout === 'default' ? (
                    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {/* how far the track has come, and the two times beside it */}
                        {progress !== null ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ fontSize: 11, color: theme.palette.text.secondary }}>
                                    {asTime(elapsed)}
                                </span>
                                <div
                                    style={{
                                        flex: 1,
                                        height: 4,
                                        borderRadius: 2,
                                        background: theme.palette.divider,
                                        overflow: 'hidden',
                                    }}
                                >
                                    <div
                                        style={{
                                            width: `${progress}%`,
                                            height: '100%',
                                            background: accent,
                                            transition: 'width 1s linear',
                                        }}
                                    />
                                </div>
                                <span style={{ fontSize: 11, color: theme.palette.text.secondary }}>
                                    {asTime(duration)}
                                </span>
                            </div>
                        ) : null}

                        {/* seven buttons do not fit on every card: what does not fit goes into a second row */}
                        <div
                            style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 10,
                            }}
                        >
                            {data.oidShuffle
                                ? round(
                                      <ShuffleIcon style={fill} />,
                                      () => context.setValue(data.oidShuffle as string, !shuffle),
                                      false,
                                      shuffle,
                                  )
                                : null}
                            {data.oidPrev
                                ? round(<PreviousIcon style={fill} />, () =>
                                      context.setValue(data.oidPrev as string, true),
                                  )
                                : null}
                            {round(
                                <IconPlayPause
                                    running={playing}
                                    fontSize={bigIconSize}
                                />,
                                togglePlay,
                                true,
                            )}
                            {data.oidStop
                                ? round(<StopIcon style={fill} />, () => context.setValue(data.oidStop as string, true))
                                : null}
                            {data.oidNext
                                ? round(<NextIcon style={fill} />, () => context.setValue(data.oidNext as string, true))
                                : null}
                            {data.oidRepeat
                                ? round(
                                      repeat === 1 ? <RepeatOneIcon style={fill} /> : <RepeatIcon style={fill} />,
                                      // off, one track, all of them, and round again
                                      () => context.setValue(data.oidRepeat as string, (repeat + 1) % 3),
                                      false,
                                      repeat === 1 || repeat === 2,
                                  )
                                : null}
                        </div>

                        {data.oidVolume ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span
                                    style={{
                                        display: 'flex',
                                        width: iconSize,
                                        height: iconSize,
                                        flexShrink: 0,
                                        color: muted ? accents.red : theme.palette.text.secondary,
                                        cursor: data.oidMute && !context.editMode ? 'pointer' : undefined,
                                    }}
                                    onClick={() =>
                                        data.oidMute && !context.editMode
                                            ? context.setValue(data.oidMute, !muted)
                                            : undefined
                                    }
                                >
                                    {muted ? <MutedIcon style={fill} /> : <VolumeIcon style={fill} />}
                                </span>
                                {/* at its minimum the knob stands half beside the rail, on the mute button (#757) */}
                                <div style={{ flex: 1, minWidth: 0, padding: '0 10px' }}>
                                    <FatSlider
                                        value={volume ?? volumeLimits.min}
                                        min={volumeLimits.min}
                                        max={volumeLimits.max}
                                        step={volumeLimits.step}
                                        color={accent}
                                        disabled={context.editMode}
                                        onChange={value => context.preview('oidVolume', value, true)}
                                        onChangeCommitted={value => {
                                            context.preview('oidVolume', value, false);
                                            context.setValue(data.oidVolume as string, value);
                                        }}
                                    />
                                </div>
                            </div>
                        ) : null}
                    </div>
                ) : null,
        };
    },
});

export default mediaDevice;
