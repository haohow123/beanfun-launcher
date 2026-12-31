package settings

// Service is the Wails-bound facade that lets the UI ask whether the settings file is healthy.
type Service struct {
	file    *File
	version string
}

func NewService(f *File, version string) *Service {
	return &Service{file: f, version: version}
}

func (s *Service) Version() string {
	return s.version
}

// Status re-reads the settings file and reports its health.
func (s *Service) Status() Status {
	return s.file.Status()
}

func (s *Service) Appearance() string {
	return s.file.LoadAppearance()
}

func (s *Service) SetAppearance(a string) error {
	return s.file.SaveAppearance(a)
}
