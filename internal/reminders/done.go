package reminders

import (
	"context"
	"slices"
	"time"
)

const dayHeartbeatName = "reminder-day"

func (s *Service) SetTaskDone(day, name string, done bool) error {
	if day != s.today() {
		s.onChanged()
		return nil
	}
	s.reload()
	return s.update(func(p *Prefs) {
		var names []string
		if p.DoneOn == day {
			names = slices.Clone(p.Done)
		}
		if !done {
			names = slices.DeleteFunc(names, func(n string) bool { return n == name })
		} else if !slices.Contains(names, name) {
			names = append(names, name)
		}
		p.DoneOn, p.Done = day, names
	})
}

func (s *Service) watchDay() {
	shown := s.today()
	s.sched.Heartbeat(dayHeartbeatName, 0, func(context.Context) time.Duration {
		if today := s.today(); today != shown {
			shown = today
			s.onChanged()
		}
		return untilNextMinute(s.now())
	})
}
