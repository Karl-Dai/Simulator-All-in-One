package fecbus

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"runtime"

	"github.com/Karl-Dai/Simulator-All-in-One/internal/suite"
	configstore "github.com/Karl-Dai/Simulator-All-in-One/storage/go"
	suitehost "github.com/Karl-Dai/Simulator-All-in-One/ui"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/menu"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed all:assets
var assets embed.FS

// Only the device editor arms the guard, after subscribing to the close event.
func (a *App) EnableConfigurationClose() {
	a.mu.Lock()
	a.closeEnabled = true
	a.mu.Unlock()
}

func (a *App) requestClose(quit func()) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if !a.closeEnabled {
		return false
	}
	a.closeQuit = quit
	return true
}

func (a *App) beforeClose(ctx context.Context) bool {
	if !a.requestClose(func() { wailsruntime.Quit(ctx) }) {
		return false
	}
	// A previous attempt may have been cancelled by the editor.
	wailsruntime.EventsEmit(ctx, "saio-before-close")
	return true
}

func (a *App) ConfirmConfigurationClose() {
	a.mu.Lock()
	quit := a.closeQuit
	if quit != nil {
		a.closeQuit, a.closeEnabled = nil, false
	}
	a.mu.Unlock()
	if quit != nil {
		quit()
	}
}

func Run(role, title string) {
	root, err := suite.DefaultDataDir()
	if err != nil {
		log.Fatal(err)
	}
	if err = os.Setenv("SIMLAB_DATA_DIR", root); err != nil {
		log.Fatal(err)
	}
	a, err := newApp(root, role)
	if err != nil {
		log.Fatal(err)
	}
	defer a.store.Close()
	var m *menu.Menu
	if runtime.GOOS == "darwin" {
		m = menu.NewMenu()
		m.Append(menu.AppMenu())
		m.Append(menu.EditMenu())
	}
	frontend, err := fs.Sub(assets, "assets/dist")
	if err != nil {
		log.Fatal(err)
	}
	err = wails.Run(&options.App{
		Title: title, Width: 1120, Height: 740, MinWidth: 800, MinHeight: 560, Menu: m,
		AssetServer:   &assetserver.Options{Assets: frontend},
		OnBeforeClose: a.beforeClose,
		OnShutdown:    func(context.Context) { a.Stop() },
		Bind:          []interface{}{a, suitehost.NewAppearance(true, configstore.ReadJSON)},
		Mac:           &mac.Options{TitleBar: mac.TitleBarDefault()},
		Windows:       &windows.Options{WebviewUserDataPath: filepath.Join(root, "fecbus-"+role, "webview")},
	})
	if err != nil {
		log.Fatal(err)
	}
}
