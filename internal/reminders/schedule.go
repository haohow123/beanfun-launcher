package reminders

import (
	"slices"
	"time"
)

const (
	midnight   = "00:00"
	clockFmt   = "15:04"
	dayFmt     = "2006-01-02"
	maxTickLag = 3 * time.Minute
)

func dueTimes(last, now time.Time, times []string, midnightDone string) []time.Time {
	var due []time.Time
	if slices.Contains(times, midnight) && midnightDone != now.Format(dayFmt) {
		due = append(due, startOfDay(now))
	}
	now = wallMinute(now)
	from := wallMinute(last).Add(time.Minute)
	if now.Sub(from) >= maxTickLag {
		from = now
	}
	for at := from; !at.After(now); at = at.Add(time.Minute) {
		clock := at.Format(clockFmt)
		if clock != midnight && slices.Contains(times, clock) {
			due = append(due, at)
		}
	}
	return due
}

func startOfDay(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, t.Location())
}

func wallMinute(t time.Time) time.Time {
	return t.Round(0).Truncate(time.Minute)
}

func untilNextMinute(now time.Time) time.Duration {
	return wallMinute(now).Add(time.Minute).Sub(now.Round(0)) + 50*time.Millisecond
}
