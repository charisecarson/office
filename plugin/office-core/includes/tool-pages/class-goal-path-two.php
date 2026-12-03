<?php
/**
 * Второй «Путь к цели» в проекте.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

defined( 'ABSPATH' ) || exit;

/**
 * Второй «Путь к цели» в проекте: тот же код, проверки и шаблон, свои данные (решение № 859).
 */
final class Goal_Path_Two extends Goal_Path {

	/**
	 * Ключ страницы.
	 */
	public function key(): string {
		return 'goal-path-2';
	}

	/**
	 * Название вкладки.
	 */
	public function title(): string {
		return 'Путь к цели 2';
	}
}
