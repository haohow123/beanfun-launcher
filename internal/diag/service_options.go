//go:build windows || darwin

package diag

import "github.com/wailsapp/wails/v3/pkg/application"

var ServiceOptions = application.ServiceOptions{MarshalError: BoundMethodError}
