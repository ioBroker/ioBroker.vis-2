import React, { Component } from 'react';

import {
    MenuItem,
    Select,
    Dialog,
    DialogTitle,
    Button,
    DialogContent,
    DialogActions,
    IconButton,
    CircularProgress,
    LinearProgress,
} from '@mui/material';

import { HelpOutlined as HelpOutline, Check as CheckIcon } from '@mui/icons-material';

import { I18n, type ThemeType } from '@iobroker/gui-components';

import { readFile } from '@/Vis/visUtils';
import { CustomEditor } from '@/Components/CustomEditor';

interface CSSProps {
    projectName: string;
    socket: any;
    saveCssFile: (directory: string, file: string, value: string) => void;
    adapterId: string;
    themeType: ThemeType;
    maxWidth?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    editMode: boolean;
}
interface CSSState {
    type: 'global' | 'local';
    localCss: string;
    globalCss: string;
    showHelp: boolean;
    saving: boolean;
    /** both CSS files are read: until then the editor would show (and save) an empty text */
    loaded: boolean;
}

export default class CSS extends Component<CSSProps, CSSState> {
    private localCssTimer: ReturnType<typeof setTimeout> | null = null;
    private globalCssTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(props: CSSProps) {
        super(props);
        this.state = {
            type: 'global',
            localCss: '',
            globalCss: '',
            showHelp: false,
            saving: false,
            loaded: false,
        };
    }

    async componentDidMount(): Promise<void> {
        const newState: Partial<CSSState> = { globalCss: '', localCss: '', loaded: true };
        try {
            newState.globalCss = (await readFile(
                this.props.socket,
                this.props.adapterId,
                'vis-common-user.css',
            )) as string;
        } catch (e) {
            if (e !== 'Not exists') {
                console.warn(`Cannot loading global CSS: ${e as Error}`);
            }
        }
        try {
            newState.localCss = (await readFile(
                this.props.socket,
                this.props.adapterId,
                `${this.props.projectName}/vis-user.css`,
            )) as string;
        } catch (e) {
            if (e !== 'Not exists') {
                console.warn(`Cannot load project CSS: ${e as Error}`);
            }
        }
        if (window.localStorage.getItem('CSS.type')) {
            newState.type = window.localStorage.getItem('CSS.type') as 'global' | 'local';
        }
        this.setState(newState as CSSState);
    }

    componentWillUnmount(): void {
        this.flushSave();
    }

    /** Writes a save that still waits for its timer right away, so that no typed text is lost */
    flushSave(): void {
        if (this.globalCssTimer) {
            clearTimeout(this.globalCssTimer);
            this.globalCssTimer = null;
            this.props.saveCssFile(this.props.adapterId, 'vis-common-user.css', this.state.globalCss);
        }
        if (this.localCssTimer) {
            clearTimeout(this.localCssTimer);
            this.localCssTimer = null;
            this.props.saveCssFile(this.props.adapterId, `${this.props.projectName}/vis-user.css`, this.state.localCss);
        }
    }

    save(value: string, saveType: 'global' | 'local'): void {
        if (!this.state.loaded) {
            // the files are not read yet: saving now would overwrite them
            return;
        }
        const newState: Partial<CSSState> = { saving: true };
        if (saveType === 'global') {
            newState.globalCss = value;
        } else {
            newState.localCss = value;
        }

        this.setState(newState as CSSState, () => {
            if (saveType === 'global') {
                if (this.globalCssTimer) {
                    clearTimeout(this.globalCssTimer);
                    this.globalCssTimer = null;
                }
                this.globalCssTimer = setTimeout(() => {
                    this.setState({ saving: false });
                    this.globalCssTimer = null;
                    // inform views about changed CSS
                    this.props.saveCssFile(this.props.adapterId, 'vis-common-user.css', value);
                }, 1000);
            } else {
                if (this.localCssTimer) {
                    clearTimeout(this.localCssTimer);
                    this.localCssTimer = null;
                }
                this.localCssTimer = setTimeout(() => {
                    this.localCssTimer = null;
                    this.setState({ saving: false });
                    // inform views about changed CSS
                    this.props.saveCssFile(this.props.adapterId, `${this.props.projectName}/vis-user.css`, value);
                }, 1000);
            }
        });
    }

    render(): React.JSX.Element {
        const value = this.state.type === 'global' ? this.state.globalCss : this.state.localCss;

        const toolbar = (
            <>
                {this.state.showHelp ? (
                    <Dialog
                        open={!0}
                        maxWidth={this.props.maxWidth || 'md'}
                    >
                        <DialogTitle>{I18n.t('Explanation')}</DialogTitle>
                        <DialogContent>
                            {this.state.type === 'global' ? I18n.t('help_css_global') : I18n.t('help_css_project')}
                        </DialogContent>
                        <DialogActions>
                            <Button
                                color="grey"
                                variant="contained"
                                onClick={() => this.setState({ showHelp: false })}
                                startIcon={<CheckIcon />}
                            >
                                {I18n.t('Ok')}
                            </Button>
                        </DialogActions>
                    </Dialog>
                ) : null}
                <Select
                    variant="standard"
                    value={this.state.type}
                    onChange={e => {
                        this.flushSave();
                        this.setState({ type: e.target.value, saving: false });
                        window.localStorage.setItem('CSS.type', e.target.value);
                    }}
                >
                    <MenuItem value="global">{I18n.t('Global')}</MenuItem>
                    <MenuItem value="local">{I18n.t('css_project')}</MenuItem>
                </Select>
                <IconButton
                    onClick={() => this.setState({ showHelp: true })}
                    size="small"
                >
                    <HelpOutline />
                </IconButton>
                {this.state.saving ? <CircularProgress size={20} /> : null}
            </>
        );

        if (!this.state.loaded) {
            return <LinearProgress />;
        }

        return (
            <CustomEditor
                key={this.state.type}
                type="css"
                themeType={this.props.themeType}
                readOnly={!this.props.editMode}
                value={value}
                onChange={newValue => this.save(newValue, this.state.type)}
                width="100%"
                height="100%"
                toolbar={toolbar}
            />
        );
    }
}
